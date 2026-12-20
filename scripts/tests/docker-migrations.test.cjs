// Validate Docker's original generator/reconciler with per-installation settings.
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const {execFileSync,spawnSync}=require('node:child_process'),{randomUUID}=require('node:crypto');
const image=process.argv[2]||'sheetconnect:original-migrations';
const root=path.resolve(__dirname,'../..'),stage=path.join(root,'gitignore');fs.mkdirSync(stage,{recursive:true});
const fixture=fs.mkdtempSync(path.join(stage,'original-migration-test-'));
const name='sheetconnect-original-'+randomUUID().slice(0,8),password=randomUUID(),app=name+'-app',updated=name+':updated';
const docker=(...args)=>execFileSync('docker',args,{encoding:'utf8',stdio:['pipe','pipe','pipe'],timeout:120000});
const env=['--network',name,'-e','DB_HOST=postgres','-e','DB_USER=owner','-e',`DB_PASSWORD=${password}`,'-e','DB_NAME=customer_records','-e','PROJECT_ENVIRONMENT=PRODUCTION','-e','DB_SCHEMA_NAME_PROD=chosen_schema'];
const query=statement=>docker('exec',name,'psql','-U','owner','-d','customer_records','-Atc',statement).trim();
const pause=ms=>new Promise(resolve=>setTimeout(resolve,ms));
async function waitFor(check,label){for(let i=0;i<80;i++){try{if(await check())return;}catch{}await pause(400);}throw Error('Timed out: '+label);}
async function start(version){try{docker('rm','-f',app);}catch{}docker('run','-d','--name',app,...env,version);await waitFor(()=>{docker('exec',app,'node','-e',"fetch('http://127.0.0.1:3000/api/setup').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))");return true;},'server after migration');}
async function main(){try{
 docker('network','create',name);
 docker('run','-d','--name',name,'--network',name,'--network-alias','postgres','-e','POSTGRES_DB=customer_records','-e','POSTGRES_USER=owner','-e',`POSTGRES_PASSWORD=${password}`,'postgres:16-alpine');
 await waitFor(()=>{docker('exec',name,'pg_isready','-U','owner','-d','customer_records');return true;},'PostgreSQL');
 query("CREATE SCHEMA chosen_schema; CREATE TABLE chosen_schema._sheetconnect_sql_migrations (name text PRIMARY KEY, checksum text); INSERT INTO chosen_schema._sheetconnect_sql_migrations VALUES ('old_removed_migration.sql','old-checksum');");
 await start(image);
 const startupLog=docker('logs',app);
 assert.match(startupLog,/Database migrations completed successfully/);
 assert.doesNotMatch(startupLog,/Found \d+ expected columns|already exists with correct rule/,'Normal startup hides per-column and per-constraint chatter');
 assert.equal(query("SELECT count(*) FROM information_schema.tables WHERE table_schema='chosen_schema' AND table_name='admin_users'"),'1');
 assert.equal(query("SELECT count(*) FROM information_schema.tables WHERE table_schema='public' AND table_name='admin_users'"),'0','Runtime schema must come from the supplied environment');
 assert.ok(Number(query("SELECT count(*) FROM information_schema.table_constraints WHERE constraint_schema='chosen_schema' AND constraint_type='FOREIGN KEY'")) >= 25,'Fresh migration creates foreign key constraints');
 query("INSERT INTO chosen_schema.projects (name) VALUES ('Keep this customer project')");
 let projects=fs.readFileSync(path.join(root,'src/lib/drizzle/schema/projects.ts'),'utf8');
 projects=projects.replace("description: text('description'),","description: text('description'),\n    releaseNote: text('release_note'),");
 fs.writeFileSync(path.join(fixture,'projects.ts'),projects);
 fs.writeFileSync(path.join(fixture,'release-notes.ts'),"import { uuid, text } from 'drizzle-orm/pg-core';\nimport { createSchemaAwareTable } from '../schema-helper';\nexport const releaseNotes=createSchemaAwareTable('release_notes',{id:uuid('id').primaryKey().defaultRandom(),message:text('message')});\n");
 fs.writeFileSync(path.join(fixture,'index.ts'),fs.readFileSync(path.join(root,'src/lib/drizzle/schema/index.ts'),'utf8')+"\nexport * from './release-notes';\n");
 fs.writeFileSync(path.join(fixture,'Dockerfile'),`FROM ${image}\nCOPY --chown=1001:1001 projects.ts release-notes.ts index.ts /app/src/lib/drizzle/schema/\n`);
 docker('build','-q','-t',updated,fixture);
 await start(updated);
 assert.equal(query("SELECT count(*) FROM information_schema.columns WHERE table_schema='chosen_schema' AND table_name='projects' AND column_name='release_note'"),'1');
 assert.equal(query("SELECT count(*) FROM information_schema.tables WHERE table_schema='chosen_schema' AND table_name='release_notes'"),'1');
 assert.equal(query('SELECT name FROM chosen_schema.projects'),'Keep this customer project');
 const rerun=docker('run','--rm',...env,updated,'migrate');
 assert.match(rerun,/Database migrations completed successfully/);
 assert.doesNotMatch(docker('logs',name),/ERROR:.*constraint.*already exists/,'Repeat migration must not reapply foreign keys');
 const verbose=docker('run','--rm',...env,updated,'migrate','--verbose');
 assert.match(verbose,/Found \d+ expected columns/,'Verbose mode exposes migration details');
 const failed=spawnSync('docker',['run','--rm',...env,'-e','DB_PASSWORD=incorrect-test-password',updated,'migrate'],{encoding:'utf8',timeout:120000});
 assert.notEqual(failed.status,0,'Failed migrations exit unsuccessfully');
 assert.match(failed.stderr,/password authentication failed/i,'Real database errors stay visible');
 assert.doesNotMatch(failed.stdout,/Database migrations completed successfully/);
 assert.equal(query('SELECT name FROM chosen_schema.projects'),'Keep this customer project','Repeat reconciliation preserves existing records');
 assert.equal(query('SELECT name FROM chosen_schema._sheetconnect_sql_migrations'),'old_removed_migration.sql','Old history does not block or get erased');
 const files=docker('exec',app,'sh','-c','find /app/runtime-migrations -name "*.sql"').trim();assert.equal(files,'','Temporary SQL is cleaned up');
 console.log('PASS: Docker generates from current TS models with supplied database/schema, adds new columns/tables, preserves existing records, ignores old filename histories and reruns successfully.');
} catch(error){const log=spawnSync('docker',['logs','--tail','20',app],{encoding:'utf8'});console.error(log.stdout+log.stderr);throw error;}finally{
 for(const container of [app,name]){try{docker('rm','-f','-v',container);}catch{}}
 try{docker('image','rm',updated);}catch{}try{docker('network','rm',name);}catch{}
 if(path.dirname(path.resolve(fixture))!==path.resolve(stage)||!path.basename(fixture).startsWith('original-migration-test-'))throw Error('Unexpected fixture directory');
 fs.rmSync(fixture,{recursive:true,force:true});
}}
main().catch(error=>{console.error(error.stderr?.toString()||error.message);process.exitCode=1;});
