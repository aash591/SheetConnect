const assert=require('node:assert/strict'),path=require('node:path'),vm=require('node:vm'),{test}=require('node:test'),{buildSync}=require('esbuild');
const root=path.resolve(__dirname,'../..');
const output=buildSync({entryPoints:[path.join(root,'src/app/(admin)/workflows/ProjectComponents/grid/UniverSheet/workbookConverter.ts')],bundle:true,platform:'node',format:'cjs',write:false,logLevel:'silent'}).outputFiles[0].text;
const sandbox={module:{exports:{}},require};vm.runInNewContext(output,sandbox);
const convert=sandbox.module.exports.convertToWorkbook;
function sheet(rows){return convert({projectId:'test',tables:[{id:'sheet',tableName:'test',displayName:'Test',columns:[{id:'column',columnName:'Name',displayName:'Name',dataType:'text',order:0}],rows,totalRows:rows.length}]},'test').sheets.sheet;}
test('unplaced/zero row positions never allocate billions of rows or overwrite the header',()=>{
 const result=sheet([{id:'first',_rowIndex:0,Name:'first'},{id:'second',_rowIndex:2147483647,Name:'second'}]);
 assert.ok(result.rowCount<300);assert.equal(result.cellData[0][0].v,'Name');assert.equal(result.cellData[1][0].v,'first');assert.equal(result.cellData[2][0].v,'second');
});
test('fallback rows do not overwrite reserved positions of other records',()=>{
 const result=sheet([{id:'unplaced',_rowIndex:2147483647,Name:'unplaced'},{id:'placed',_rowIndex:1,Name:'placed'}]);
 assert.equal(result.cellData[1][0].v,'placed');assert.equal(result.cellData[2][0].v,'unplaced');
});
test('duplicates and invalid row indices retain all records in distinct valid rows',()=>{
 const result=sheet([{id:'one',_rowIndex:2,Name:'one'},{id:'two',_rowIndex:2,Name:'two'},{id:'three',_rowIndex:-1,Name:'three'},{id:'four',_rowIndex:Infinity,Name:'four'}]);
 const values=Object.keys(result.cellData).filter(key=>key!=='0').map(key=>result.cellData[key][0].v);
 assert.equal(values.length,4);assert.equal(new Set(values).size,4);assert.ok(result.rowCount<300);
});
test('valid sparse positions are kept',()=>{
 const result=sheet([{id:'row',_rowIndex:44,Name:'sparse'}]);assert.equal(result.cellData[44][0].v,'sparse');assert.equal(result.rowCount,245);
});
