import { ForwardRefExoticComponent, RefAttributes } from 'react';
import { TextConfig } from './TextConfig';
import { NumberConfig } from './NumberConfig';
import { DateConfig } from './DateConfig';
import { SingleSelectConfig } from './SingleSelectConfig';
import { MultiSelectConfig } from './MultiSelectConfig';
import { EmailConfig } from './EmailConfig';
import { UrlConfig } from './UrlConfig';
import { AttachmentConfig } from './AttachmentConfig';
import { CreatedAtConfig } from './CreatedAtConfig';
import { UpdatedAtConfig } from './UpdatedAtConfig';
import { WhoDidConfig } from './WhoDidConfig';


type ConfigComponentRef = { getConfig: () => any };
type BaseConfigProps = {
    initialConfig?: Record<string, any>;
    projectId?: string;
    excludeTableId?: string;
};

type ConfigComponent = ForwardRefExoticComponent<BaseConfigProps & RefAttributes<ConfigComponentRef>>;

// Registry mapping data type IDs to their config components
export const DATA_TYPE_CONFIGS: Record<string, ConfigComponent> = {
    'text': TextConfig,
    'textarea': TextConfig,
    'number': NumberConfig,
    'date': DateConfig,
    'select': SingleSelectConfig,
    'multiselect': MultiSelectConfig,
    'email': EmailConfig,
    'url': UrlConfig,
    'attachment': AttachmentConfig,

    'created_at': CreatedAtConfig,
    'updated_at': UpdatedAtConfig,
    'who_did': WhoDidConfig,

};

// Get the config component for a data type, with TextConfig as default
export function getConfigComponent(dataType: string): ConfigComponent {
    return DATA_TYPE_CONFIGS[dataType] || TextConfig;
}

// Check if a data type needs projectId/excludeTableId props
export function needsProjectProps(dataType: string): boolean {
    return dataType === 'select' || dataType === 'multiselect';
}
