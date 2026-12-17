export interface FormField {
    columnId: string;
    columnName: string;
    dataType: string;
    required: boolean;

    // NEW: Field mode - determines if staff can edit or just view
    mode: 'readonly' | 'editable';

    // NEW: Card display settings - how this field appears on task cards
    cardDisplay?: {
        show: boolean;
        position: 'title' | 'subtitle' | 'meta';
    };

    label?: string; // Custom question/label for the form (if not provided, uses columnName)
    description?: string; // Field description/help text
    options?: string[];
    textValidation?: import('@workflows/grid/ColumnActions/DataTypes/TextConfig').TextValidationOptions;
    dateFormat?: import('@workflows/grid/ColumnActions/DataTypes/DateConfig').DateFormat;
    customDateFormat?: string;
    dateValidation?: { startYear?: number; endYear?: number };
    timeValidation?: { startTime?: string; endTime?: string };
    min?: number;
    max?: number;
    showCommas?: boolean;
    dataSourceType?: 'manual' | 'table';
    sourceTableId?: string;
    sourceColumnId?: string;
    displayStyle?: 'dropdown' | 'radio' | 'search' | 'list';
    radioStyle?: 'default' | 'card' | 'pill';
    emailValidation?: import('@workflows/grid/ColumnActions/DataTypes/EmailConfig').EmailValidationOptions;
    urlValidation?: import('@workflows/grid/ColumnActions/DataTypes/UrlConfig').UrlValidationOptions;
    config?: any;

    // Conditional visibility: only show this field when another field in the
    // same form answers a condition. Uses the same operators as the Step 1
    // trigger condition (see ActionBuilder/conditionOperators.ts).
    //
    // `operator` is optional so rules saved under the original two-field
    // { fieldId, value } shape keep working — a missing operator means 'equals'.
    showIf?: {
        fieldId: string;
        operator?: import('@workflows/Actions/ActionBuilder/conditionOperators').ConditionOperator;
        comparisonType?: import('@workflows/Actions/ActionBuilder/conditionOperators').ComparisonType;
        value?: any;
    };
}

export interface FormFieldProps {
    field: FormField;
    value: any;
    onChange: (value: any) => void;
    projectId?: string;
    publicFormSlug?: string; // When set, use public API endpoints (no auth required)
    workflowId?: string;
    taskId?: string;
}
