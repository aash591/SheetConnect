// Menu configuration for UniverSheet
// Controls which menu items are hidden in the UI

/**
 * Menu items to hide in UniverSheet
 * These are not needed for a database-style spreadsheet use case
 * 
 * Reference: https://univer.ai/guides/sheets/features/core/#menu-item-id-list
 */
export const HIDDEN_MENU_ITEMS: Record<string, { hidden: true }> = {
    // =============================================
    // MERGE CELLS - Not suitable for database rows
    // =============================================
    'sheet.command.add-worksheet-merge': { hidden: true },
    'sheet.command.add-worksheet-merge-all': { hidden: true },
    'sheet.command.add-worksheet-merge-vertical': { hidden: true },
    'sheet.command.add-worksheet-merge-horizontal': { hidden: true },
    'sheet.command.remove-worksheet-merge': { hidden: true },

    // =============================================
    // FREEZE - Handled automatically for header row
    // =============================================
    'sheet.menu.sheet-frozen': { hidden: true },
    'sheet.header-menu.sheet-frozen': { hidden: true },

    // =============================================
    // PROTECTION - Using our own permission system
    // =============================================
    'sheet.contextMenu.permission': { hidden: true },
    'sheet.command.add-range-protection-from-toolbar': { hidden: true },

    // =============================================
    // PRINT 
    // =============================================
    //'sheet.menu.print': { hidden: true },

    // =============================================
    // EDIT HISTORY - Using our own audit system
    // =============================================
    'univer.operation.toggle-edit-history': { hidden: true },

    // =============================================
    // DATA CONNECTOR 
    // =============================================
    'data-connector.operation.sidebar': { hidden: true },

    // =============================================
    // FILE IMPORT/EXPORT 
    // =============================================
    //'sheets-exchange-client.operation.exchange': { hidden: true },

    // =============================================
    // CHARTS 
    // =============================================
    //'sheet.command.menu-insert-chart': { hidden: true },

    // =============================================
    // SPARKLINES 
    // =============================================
    //'sheet.operation.open-sparkline-selector': { hidden: true },

    // =============================================
    // PIVOT TABLES 
    // =============================================
    //'sheet.operation.open-pivot-table-range-selector-panel': { hidden: true },

    // =============================================
    // CONDITIONAL FORMATTING 
    // =============================================
    // 'sheet.operation.open.conditional.formatting.panel': { hidden: true },

    // =============================================
    // INSERT ROW/COLUMN 
    // =============================================
    'sheet.menu.cell-insert': { hidden: true },
    'sheet.command.insert-row-before': { hidden: true },
    'sheet.command.insert-col-before': { hidden: true },
    'sheet.command.insert-range-move-right-confirm': { hidden: true },
    'sheet.command.insert-range-move-down-confirm': { hidden: true },

    // Row header insert options
    'sheet.command.insert-multi-rows-above': { hidden: true },
    'sheet.command.insert-multi-rows-after': { hidden: true },

    // Column header insert options
    'sheet.command.insert-multi-cols-before': { hidden: true },
    'sheet.command.insert-multi-cols-right': { hidden: true },

    // =============================================
    // DELETE MENU 
    // =============================================
    //'sheet.menu.delete': { hidden: true },
    //'sheet.command.remove-row-confirm': { hidden: true },
    'sheet.command.remove-col-confirm': { hidden: true },
    'sheet.command.delete-range-move-left-confirm': { hidden: true },
    'sheet.command.delete-range-move-up-confirm': { hidden: true },
};

export function getSheetMenuConfig(canManageProtection: boolean): Record<string, { hidden: true }> {
    const menu = { ...HIDDEN_MENU_ITEMS };

    if (canManageProtection) {
        delete menu['sheet.contextMenu.permission'];
        delete menu['sheet.command.add-range-protection-from-toolbar'];
    }

    return menu;
}

/**
 * Additional menu items that can be optionally hidden
 * Uncomment to hide these items as well
 */
export const OPTIONAL_HIDDEN_MENU_ITEMS: Record<string, { hidden: true }> = {
    // Formula functions
    // 'formula-ui.operation.insert-function': { hidden: true },
    // 'formula-ui.operation.more-functions': { hidden: true },

    // Sort
    // 'sheet.menu.sheets-sort': { hidden: true },

    // Filter
    // 'sheet.command.smart-toggle-filter': { hidden: true },

    // Data validation
    // 'sheet.menu.data-validation': { hidden: true },

    // Comments
    // 'thread-comment-ui.operation.toggle-panel': { hidden: true },

    // Hyperlinks  
    // 'sheet.operation.insert-hyper-link-toolbar': { hidden: true },

    // Find & Replace
    // 'ui.operation.open-find-dialog': { hidden: true },

    // Undo/Redo
    // 'univer.command.undo': { hidden: true },
    // 'univer.command.redo': { hidden: true },
};
