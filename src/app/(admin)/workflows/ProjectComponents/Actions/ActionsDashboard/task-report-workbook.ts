import ExcelJS from 'exceljs';

export interface TaskReport {
    day: string;
    timeZone: string;
    rows: Array<{
        title: string | null;
        action: string | null;
        project: string;
        team: string | null;
        status: string | null;
        dueAt: string | null;
        completedAt: string | null;
        createdAt: string;
        details: unknown;
        sheet: string;
        sheetRowIndex: number;
    }>;
}

const statuses: Record<string, string> = {
    pending: 'Pending',
    in_progress: 'In progress',
    completed: 'Completed',
};

export async function downloadTaskWorkbook(report: TaskReport, label: string) {
    const workbook = new ExcelJS.Workbook();
    const sheet = workbook.addWorksheet('Tasks', { views: [{ state: 'frozen', ySplit: 3 }] });
    const dates = new Intl.DateTimeFormat('sv-SE', {
        timeZone: report.timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    });
    const formatDate = (value: string | null) => value ? dates.format(new Date(value)) : null;

    const headers = ['Saved task title', 'Action', 'Project', 'Team', 'Status', 'Due', 'Completed', 'Created', 'Saved task details', 'Source sheet', 'Sheet row'];
    sheet.columns = [38, 28, 22, 20, 16, 21, 21, 21, 70, 24, 12].map(width => ({ width }));
    sheet.addRow([label]);
    sheet.mergeCells(1, 1, 1, headers.length);
    sheet.getCell('A1').font = { bold: true, size: 14, color: { argb: 'FF185C37' } };
    sheet.addRow([`As of ${report.day} (${report.timeZone})`]);
    sheet.mergeCells(2, 1, 2, headers.length);
    const header = sheet.addRow(headers);
    header.eachCell(cell => {
        cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF185C37' } };
    });
    sheet.autoFilter = { from: { row: 3, column: 1 }, to: { row: report.rows.length + 3, column: headers.length } };

    for (const task of report.rows) {
        const details = task.details && typeof task.details === 'object' && !Array.isArray(task.details)
            ? Object.entries(task.details)
                .filter(([, value]) => value !== null && value !== '')
                .map(([key, value]) => `${key.replace(/_/g, ' ')}: ${typeof value === 'object' ? JSON.stringify(value) : String(value)}`)
                .join(' | ')
            : '';
        sheet.addRow([
            task.title || task.action || 'Task', task.action, task.project, task.team,
            task.status ? statuses[task.status] ?? task.status : null,
            formatDate(task.dueAt), formatDate(task.completedAt), formatDate(task.createdAt),
            details.slice(0, 32767),
            task.sheet, task.sheetRowIndex > 0 ? task.sheetRowIndex + 1 : null,
        ]);
    }

    const buffer = await workbook.xlsx.writeBuffer();
    const blob = new Blob([new Uint8Array(buffer)], {
        type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const filename = label.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').slice(0, 120);
    link.href = url;
    link.download = `${filename} - ${report.day}.xlsx`;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
