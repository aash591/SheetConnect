CREATE TABLE "sheetconnect_demo"."admin_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"admin_user_id" uuid,
	"session_token" varchar(255) NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"ip_address" varchar(255),
	"user_agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "admin_sessions_session_token_unique" UNIQUE("session_token")
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."admin_users" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"username" varchar(100) NOT NULL,
	"password_hash" varchar(255) NOT NULL,
	"email" varchar(255),
	"phone" varchar(20),
	"avatar_url" text,
	"role" varchar(50) DEFAULT 'member' NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"deleted_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_login" timestamp with time zone,
	CONSTRAINT "admin_users_username_unique" UNIQUE("username"),
	CONSTRAINT "admin_users_email_unique" UNIQUE("email")
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."projects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text,
	"owner_id" uuid,
	"status" varchar(50) DEFAULT 'active',
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" varchar(50) DEFAULT 'member',
	"joined_at" timestamp with time zone DEFAULT now(),
	CONSTRAINT "unique_team_members_team_user" UNIQUE("team_id","user_id")
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"name" varchar(255) NOT NULL,
	"description" text,
	"permissions" jsonb DEFAULT '{"projects":{"read":true,"create":false,"update":false,"delete":false},"sheets":{"read":true,"create":false,"edit":false,"delete":false},"charts":{"read":true,"create":false,"edit":false,"delete":false},"actions":{"read":true,"create":false,"edit":false,"delete":false},"teams":{"read":true,"create":false,"edit":false,"delete":false,"manageMembers":false}}'::jsonb NOT NULL,
	"is_default" boolean DEFAULT false,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unique_project_team_name" UNIQUE("project_id","name")
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_fonts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" text NOT NULL,
	"bl" integer,
	"it" integer,
	"ul" text,
	"ul_show" integer,
	"ul_follow_font_color" integer,
	"ul_color_rgb" text,
	"ul_color_theme" smallint,
	"ul_line_type" smallint,
	"bbl_show" integer,
	"bbl_follow_font_color" integer,
	"bbl_color_rgb" text,
	"bbl_color_theme" smallint,
	"bbl_line_type" smallint,
	"st" integer,
	"st_follow_font_color" integer,
	"st_color_rgb" text,
	"st_color_theme" smallint,
	"st_line_type" smallint,
	"ol" integer,
	"ol_follow_font_color" integer,
	"ol_color_rgb" text,
	"ol_color_theme" smallint,
	"ol_line_type" smallint,
	"ff" text,
	"fs" real,
	"cl_rgb" text,
	"cl_theme" smallint,
	"script" text
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_fills" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" text NOT NULL,
	"pattern_type" text,
	"fg_rgb" text,
	"fg_theme" smallint,
	"bg_rgb" text,
	"bg_theme" smallint
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_borders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" text NOT NULL,
	"t_style" text,
	"t_color" text,
	"t_color_theme" smallint,
	"b_style" text,
	"b_color" text,
	"b_color_theme" smallint,
	"l_style" text,
	"l_color" text,
	"l_color_theme" smallint,
	"r_style" text,
	"r_color" text,
	"r_color_theme" smallint,
	"inner_h_style" text,
	"inner_h_color" text,
	"inner_h_color_theme" smallint,
	"inner_v_style" text,
	"inner_v_color" text,
	"inner_v_color_theme" smallint,
	"diag_up" integer,
	"diag_down" integer,
	"diag_style" text,
	"diag_color" text,
	"diag_color_theme" smallint,
	"tl_br_style" text,
	"tl_br_color" text,
	"tl_br_color_theme" smallint,
	"tl_bc_style" text,
	"tl_bc_color" text,
	"tl_bc_color_theme" smallint,
	"tl_mr_style" text,
	"tl_mr_color" text,
	"tl_mr_color_theme" smallint,
	"bl_tr_style" text,
	"bl_tr_color" text,
	"bl_tr_color_theme" smallint,
	"ml_tr_style" text,
	"ml_tr_color" text,
	"ml_tr_color_theme" smallint,
	"bc_tr_style" text,
	"bc_tr_color" text,
	"bc_tr_color_theme" smallint
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_alignments" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"hash" text NOT NULL,
	"horizontal" text,
	"vertical" text,
	"wrap_text" integer,
	"shrink_to_fit" integer,
	"indent" smallint,
	"text_rotation" smallint,
	"text_rotation_vertical" integer,
	"text_direction" smallint,
	"pad_top" real,
	"pad_right" real,
	"pad_bottom" real,
	"pad_left" real
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_styles" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"font_id" uuid,
	"fill_id" uuid,
	"border_id" uuid,
	"alignment_id" uuid,
	"num_fmt_pattern" text,
	"hash" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_shared_formulas" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" uuid NOT NULL,
	"si" text NOT NULL,
	"anchor_row_id" uuid NOT NULL,
	"anchor_column_id" uuid NOT NULL,
	"formula" text NOT NULL,
	"ref_jsonb" jsonb,
	"xf_jsonb" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."tables" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"table_name" varchar(100) NOT NULL,
	"display_name" varchar(255) NOT NULL,
	"description" text,
	"tab_color" varchar(20),
	"layout" jsonb,
	"default_style_id" uuid,
	"schema_name" varchar(50) DEFAULT 'app',
	"data_version" bigint DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "tables_table_name_unique" UNIQUE("table_name")
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."table_columns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" uuid,
	"column_name" varchar(100) NOT NULL,
	"display_name" varchar(255),
	"question_id" varchar(100),
	"data_type" varchar(50) NOT NULL,
	"relation_table_id" uuid,
	"relation_column_name" varchar(100),
	"is_nullable" boolean DEFAULT true,
	"default_value" text,
	"is_indexed" boolean DEFAULT false,
	"is_unique" boolean DEFAULT false,
	"order" integer DEFAULT 0,
	"data" jsonb,
	"default_style_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."table_rows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" uuid NOT NULL,
	"sort_key" bigint DEFAULT 0 NOT NULL,
	"submitted_workflow_ids" uuid[] DEFAULT '{}' NOT NULL,
	"submitted_at_latest" timestamp with time zone DEFAULT now() NOT NULL,
	"submitted_by_latest" uuid,
	"has_meaningful_data" boolean DEFAULT false NOT NULL,
	"search_document" text DEFAULT '' NOT NULL,
	"default_style_id" uuid,
	"created_by" uuid,
	"assigned_to" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_cells" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"table_id" uuid NOT NULL,
	"row_id" uuid NOT NULL,
	"column_id" uuid NOT NULL,
	"value_type" integer,
	"rich_text_jsonb" jsonb,
	"text_value" text,
	"number_value" double precision,
	"date_value" timestamp with time zone,
	"bool_value" boolean,
	"format_pattern" text,
	"formula" text,
	"formula_si" text,
	"formula_ref_jsonb" jsonb,
	"formula_xf_jsonb" jsonb,
	"shared_formula_id" uuid,
	"style_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unique_sheet_cells_row_column" UNIQUE("row_id","column_id")
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."sheet_permission_state" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"resources" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"objects" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"table_id" uuid,
	"assigned_team_id" uuid,
	"name" varchar(255) NOT NULL,
	"description" varchar(500),
	"stage_number" integer DEFAULT 1,
	"can_create" boolean DEFAULT false,
	"can_read" boolean DEFAULT true,
	"can_update" boolean DEFAULT false,
	"can_delete" boolean DEFAULT false,
	"form_config" jsonb,
	"is_active" boolean DEFAULT true,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"row_id" uuid NOT NULL,
	"workflow_id" uuid,
	"project_id" uuid NOT NULL,
	"table_id" uuid NOT NULL,
	"assigned_to" uuid NOT NULL,
	"assigned_team_id" uuid,
	"status" varchar(50) DEFAULT 'pending',
	"priority" varchar(20) DEFAULT 'normal',
	"due_date" timestamp with time zone,
	"started_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"snoozed_until" timestamp with time zone,
	"title" varchar(255),
	"display_data" jsonb,
	"task_notes" text,
	"completion_data" jsonb,
	"stage_number" integer,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "unique_row_user_workflow" UNIQUE("row_id","assigned_to","workflow_id")
);
--> statement-breakpoint
CREATE TABLE "sheetconnect_demo"."charts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid,
	"table_id" uuid,
	"name" varchar(255) NOT NULL,
	"chart_type" varchar(50) NOT NULL,
	"config" jsonb NOT NULL,
	"sort_order" integer DEFAULT 0,
	"is_active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."admin_sessions" ADD CONSTRAINT "admin_sessions_admin_user_id_admin_users_id_fk" FOREIGN KEY ("admin_user_id") REFERENCES "sheetconnect_demo"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."projects" ADD CONSTRAINT "projects_owner_id_admin_users_id_fk" FOREIGN KEY ("owner_id") REFERENCES "sheetconnect_demo"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "sheetconnect_demo"."teams"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."team_members" ADD CONSTRAINT "team_members_user_id_admin_users_id_fk" FOREIGN KEY ("user_id") REFERENCES "sheetconnect_demo"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."teams" ADD CONSTRAINT "teams_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "sheetconnect_demo"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_styles" ADD CONSTRAINT "sheet_styles_font_id_sheet_fonts_id_fk" FOREIGN KEY ("font_id") REFERENCES "sheetconnect_demo"."sheet_fonts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_styles" ADD CONSTRAINT "sheet_styles_fill_id_sheet_fills_id_fk" FOREIGN KEY ("fill_id") REFERENCES "sheetconnect_demo"."sheet_fills"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_styles" ADD CONSTRAINT "sheet_styles_border_id_sheet_borders_id_fk" FOREIGN KEY ("border_id") REFERENCES "sheetconnect_demo"."sheet_borders"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_styles" ADD CONSTRAINT "sheet_styles_alignment_id_sheet_alignments_id_fk" FOREIGN KEY ("alignment_id") REFERENCES "sheetconnect_demo"."sheet_alignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_shared_formulas" ADD CONSTRAINT "sheet_shared_formulas_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "sheetconnect_demo"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_shared_formulas" ADD CONSTRAINT "sheet_shared_formulas_anchor_row_id_table_rows_id_fk" FOREIGN KEY ("anchor_row_id") REFERENCES "sheetconnect_demo"."table_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_shared_formulas" ADD CONSTRAINT "sheet_shared_formulas_anchor_column_id_table_columns_id_fk" FOREIGN KEY ("anchor_column_id") REFERENCES "sheetconnect_demo"."table_columns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tables" ADD CONSTRAINT "tables_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "sheetconnect_demo"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tables" ADD CONSTRAINT "tables_default_style_id_sheet_styles_id_fk" FOREIGN KEY ("default_style_id") REFERENCES "sheetconnect_demo"."sheet_styles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."table_columns" ADD CONSTRAINT "table_columns_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "sheetconnect_demo"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."table_columns" ADD CONSTRAINT "table_columns_default_style_id_sheet_styles_id_fk" FOREIGN KEY ("default_style_id") REFERENCES "sheetconnect_demo"."sheet_styles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."table_rows" ADD CONSTRAINT "table_rows_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "sheetconnect_demo"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."table_rows" ADD CONSTRAINT "table_rows_default_style_id_sheet_styles_id_fk" FOREIGN KEY ("default_style_id") REFERENCES "sheetconnect_demo"."sheet_styles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_cells" ADD CONSTRAINT "sheet_cells_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "sheetconnect_demo"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_cells" ADD CONSTRAINT "sheet_cells_row_id_table_rows_id_fk" FOREIGN KEY ("row_id") REFERENCES "sheetconnect_demo"."table_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_cells" ADD CONSTRAINT "sheet_cells_column_id_table_columns_id_fk" FOREIGN KEY ("column_id") REFERENCES "sheetconnect_demo"."table_columns"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_cells" ADD CONSTRAINT "sheet_cells_shared_formula_id_sheet_shared_formulas_id_fk" FOREIGN KEY ("shared_formula_id") REFERENCES "sheetconnect_demo"."sheet_shared_formulas"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_cells" ADD CONSTRAINT "sheet_cells_style_id_sheet_styles_id_fk" FOREIGN KEY ("style_id") REFERENCES "sheetconnect_demo"."sheet_styles"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."sheet_permission_state" ADD CONSTRAINT "sheet_permission_state_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "sheetconnect_demo"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."workflows" ADD CONSTRAINT "workflows_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "sheetconnect_demo"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."workflows" ADD CONSTRAINT "workflows_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "sheetconnect_demo"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."workflows" ADD CONSTRAINT "workflows_assigned_team_id_teams_id_fk" FOREIGN KEY ("assigned_team_id") REFERENCES "sheetconnect_demo"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tasks" ADD CONSTRAINT "tasks_row_id_table_rows_id_fk" FOREIGN KEY ("row_id") REFERENCES "sheetconnect_demo"."table_rows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tasks" ADD CONSTRAINT "tasks_workflow_id_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "sheetconnect_demo"."workflows"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tasks" ADD CONSTRAINT "tasks_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "sheetconnect_demo"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tasks" ADD CONSTRAINT "tasks_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "sheetconnect_demo"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tasks" ADD CONSTRAINT "tasks_assigned_to_admin_users_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "sheetconnect_demo"."admin_users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tasks" ADD CONSTRAINT "tasks_assigned_team_id_teams_id_fk" FOREIGN KEY ("assigned_team_id") REFERENCES "sheetconnect_demo"."teams"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."tasks" ADD CONSTRAINT "tasks_created_by_admin_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "sheetconnect_demo"."admin_users"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."charts" ADD CONSTRAINT "charts_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "sheetconnect_demo"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sheetconnect_demo"."charts" ADD CONSTRAINT "charts_table_id_tables_id_fk" FOREIGN KEY ("table_id") REFERENCES "sheetconnect_demo"."tables"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "idx_admin_sessions_admin_user_id" ON "sheetconnect_demo"."admin_sessions" USING btree ("admin_user_id");--> statement-breakpoint
CREATE INDEX "idx_admin_sessions_session_token" ON "sheetconnect_demo"."admin_sessions" USING btree ("session_token");--> statement-breakpoint
CREATE INDEX "idx_admin_sessions_expires_at" ON "sheetconnect_demo"."admin_sessions" USING btree ("expires_at");--> statement-breakpoint
CREATE INDEX "idx_admin_users_username" ON "sheetconnect_demo"."admin_users" USING btree ("username");--> statement-breakpoint
CREATE INDEX "idx_admin_users_email" ON "sheetconnect_demo"."admin_users" USING btree ("email");--> statement-breakpoint
CREATE INDEX "idx_projects_name" ON "sheetconnect_demo"."projects" USING btree ("name");--> statement-breakpoint
CREATE INDEX "idx_projects_owner" ON "sheetconnect_demo"."projects" USING btree ("owner_id");--> statement-breakpoint
CREATE INDEX "idx_team_members_team_user" ON "sheetconnect_demo"."team_members" USING btree ("team_id","user_id");--> statement-breakpoint
CREATE INDEX "idx_teams_project" ON "sheetconnect_demo"."teams" USING btree ("project_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sheet_fonts_hash" ON "sheetconnect_demo"."sheet_fonts" USING btree ("hash");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sheet_fills_hash" ON "sheetconnect_demo"."sheet_fills" USING btree ("hash");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sheet_borders_hash" ON "sheetconnect_demo"."sheet_borders" USING btree ("hash");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sheet_alignments_hash" ON "sheetconnect_demo"."sheet_alignments" USING btree ("hash");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sheet_styles_hash" ON "sheetconnect_demo"."sheet_styles" USING btree ("hash");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_sheet_shared_formulas_table_si" ON "sheetconnect_demo"."sheet_shared_formulas" USING btree ("table_id","si");--> statement-breakpoint
CREATE INDEX "idx_sheet_shared_formulas_table_anchor" ON "sheetconnect_demo"."sheet_shared_formulas" USING btree ("table_id","anchor_row_id","anchor_column_id");--> statement-breakpoint
CREATE UNIQUE INDEX "idx_tables_table_name" ON "sheetconnect_demo"."tables" USING btree ("table_name");--> statement-breakpoint
CREATE INDEX "idx_table_columns_table_column" ON "sheetconnect_demo"."table_columns" USING btree ("table_id","column_name");--> statement-breakpoint
CREATE INDEX "idx_table_rows_table_id" ON "sheetconnect_demo"."table_rows" USING btree ("table_id");--> statement-breakpoint
CREATE INDEX "idx_table_rows_table_id_sort_key_id" ON "sheetconnect_demo"."table_rows" USING btree ("table_id","sort_key","id");--> statement-breakpoint
CREATE INDEX "idx_table_rows_table_id_created_at_id" ON "sheetconnect_demo"."table_rows" USING btree ("table_id","created_at","id");--> statement-breakpoint
CREATE INDEX "idx_table_rows_table_id_submitted_at_latest_id" ON "sheetconnect_demo"."table_rows" USING btree ("table_id","submitted_at_latest","id");--> statement-breakpoint
CREATE INDEX "idx_table_rows_submitted_workflow_ids" ON "sheetconnect_demo"."table_rows" USING gin ("submitted_workflow_ids");--> statement-breakpoint
CREATE INDEX "idx_table_rows_table_id_has_meaningful_data" ON "sheetconnect_demo"."table_rows" USING btree ("table_id","has_meaningful_data","id");--> statement-breakpoint
CREATE INDEX "idx_table_rows_assigned_to" ON "sheetconnect_demo"."table_rows" USING btree ("assigned_to");--> statement-breakpoint
CREATE INDEX "idx_sheet_cells_table_column_row" ON "sheetconnect_demo"."sheet_cells" USING btree ("table_id","column_id","row_id");--> statement-breakpoint
CREATE INDEX "idx_sheet_cells_shared_formula" ON "sheetconnect_demo"."sheet_cells" USING btree ("shared_formula_id");--> statement-breakpoint
CREATE INDEX "idx_sheet_cells_style" ON "sheetconnect_demo"."sheet_cells" USING btree ("style_id");--> statement-breakpoint
CREATE INDEX "idx_sheet_cells_column_text" ON "sheetconnect_demo"."sheet_cells" USING btree ("column_id","text_value");--> statement-breakpoint
CREATE INDEX "idx_sheet_cells_column_number" ON "sheetconnect_demo"."sheet_cells" USING btree ("column_id","number_value");--> statement-breakpoint
CREATE INDEX "idx_sheet_cells_column_date" ON "sheetconnect_demo"."sheet_cells" USING btree ("column_id","date_value");--> statement-breakpoint
CREATE INDEX "idx_sheet_cells_column_bool" ON "sheetconnect_demo"."sheet_cells" USING btree ("column_id","bool_value");--> statement-breakpoint
CREATE INDEX "idx_tasks_assigned_to" ON "sheetconnect_demo"."tasks" USING btree ("assigned_to");--> statement-breakpoint
CREATE INDEX "idx_tasks_assigned_to_status_created_at_id" ON "sheetconnect_demo"."tasks" USING btree ("assigned_to","status","created_at","id");--> statement-breakpoint
CREATE INDEX "idx_tasks_assigned_to_project_status_created_at_id" ON "sheetconnect_demo"."tasks" USING btree ("assigned_to","project_id","status","created_at","id");--> statement-breakpoint
CREATE INDEX "idx_tasks_row_id" ON "sheetconnect_demo"."tasks" USING btree ("row_id");--> statement-breakpoint
CREATE INDEX "idx_tasks_status" ON "sheetconnect_demo"."tasks" USING btree ("status");--> statement-breakpoint
CREATE INDEX "idx_tasks_due_date" ON "sheetconnect_demo"."tasks" USING btree ("due_date");--> statement-breakpoint
CREATE INDEX "idx_tasks_project_id" ON "sheetconnect_demo"."tasks" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_tasks_workflow_id" ON "sheetconnect_demo"."tasks" USING btree ("workflow_id");--> statement-breakpoint
CREATE INDEX "idx_charts_project_id" ON "sheetconnect_demo"."charts" USING btree ("project_id");--> statement-breakpoint
CREATE INDEX "idx_charts_table_id" ON "sheetconnect_demo"."charts" USING btree ("table_id");--> statement-breakpoint
CREATE INDEX "idx_charts_is_active" ON "sheetconnect_demo"."charts" USING btree ("is_active");