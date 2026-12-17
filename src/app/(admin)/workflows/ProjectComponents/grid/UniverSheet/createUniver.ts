import {
    IAuthzIoService,
    IMentionIOService,
    IUndoRedoService,
    LogLevel,
    Univer
} from '@univerjs/core';
import { FUniver } from '@univerjs/core/lib/facade';

import type { DependencyOverride, IUniverConfig, Plugin, PluginCtor } from '@univerjs/core';

type PresetPlugin = PluginCtor<Plugin> | [PluginCtor<Plugin>, ConstructorParameters<PluginCtor<Plugin>>[0]];

interface IPreset {
    plugins: PresetPlugin[];
}

interface IPresetOptions {
    lazy?: boolean;
}

type CreateUniverOptions = Partial<IUniverConfig> & {
    presets: Array<IPreset | [IPreset, IPresetOptions]>;
    plugins?: PresetPlugin[];
    override?: DependencyOverride;
    collaboration?: true;
};

export function createUniver(options: CreateUniverOptions) {
    const {
        presets,
        plugins,
        collaboration,
        override = [],
        ...config
    } = options;

    if (collaboration) {
        override.push([IUndoRedoService, null]);
        override.push([IAuthzIoService, null]);
        override.push([IMentionIOService, null]);
    }

    const univer = new Univer({
        logLevel: LogLevel.WARN,
        ...config,
        override
    });

    const registeredPlugins = new Map<
        string,
        {
            plugin: PluginCtor<Plugin>;
            options?: ConstructorParameters<PluginCtor<Plugin>>[0];
        }
    >();

    presets.forEach((presetEntry) => {
        const preset = Array.isArray(presetEntry) ? presetEntry[0] : presetEntry;

        preset.plugins.forEach((pluginEntry) => {
            const [plugin, pluginOptions] = Array.isArray(pluginEntry)
                ? [pluginEntry[0], pluginEntry[1]]
                : [pluginEntry, undefined];

            if (registeredPlugins.has(plugin.pluginName)) {
                registeredPlugins.delete(plugin.pluginName);
            }

            registeredPlugins.set(plugin.pluginName, {
                plugin,
                options: pluginOptions
            });
        });
    });

    plugins?.forEach((pluginEntry) => {
        const [plugin, pluginOptions] = Array.isArray(pluginEntry)
            ? [pluginEntry[0], pluginEntry[1]]
            : [pluginEntry, undefined];

        if (registeredPlugins.has(plugin.pluginName)) {
            throw new Error(
                `Plugin ${plugin.pluginName} already registered by presets or other ways! Repeated registration may cause potential problems, please check your code.`
            );
        }

        registeredPlugins.set(plugin.pluginName, {
            plugin,
            options: pluginOptions
        });
    });

    registeredPlugins.forEach(({ plugin, options }) => {
        univer.registerPlugin(plugin, options);
    });

    return {
        univer,
        univerAPI: FUniver.newAPI(univer)
    };
}
