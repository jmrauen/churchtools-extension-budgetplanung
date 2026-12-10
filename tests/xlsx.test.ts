import { describe, expect, it } from 'vitest';
import { columnName, crc32, toXlsx, xlsxFiles } from '../src/xlsx';

describe('Excel-Export', () => {
    it('benennt Spalten wie Excel', () => {
        expect([0, 25, 26, 27, 701, 702].map(columnName)).toEqual(['A', 'Z', 'AA', 'AB', 'ZZ', 'AAA']);
    });

    it('berechnet CRC32 korrekt', () => {
        expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    });

    it('schreibt Zahlen als Zahlen, Text maskiert und Beträge im Euro-Format', () => {
        const files = new Map(
            xlsxFiles({ name: 'Planung 2027', header: ['Nr', 'Betrag'], rows: [['A<&>"', 12.5]], moneyColumns: [1] }),
        );
        const sheet = files.get('xl/worksheets/sheet1.xml')!;
        expect(sheet).toContain('<c r="A1" s="1" t="inlineStr"><is><t xml:space="preserve">Nr</t></is></c>');
        expect(sheet).toContain('<t xml:space="preserve">A&lt;&amp;&gt;&quot;</t>');
        expect(sheet).toContain('<c r="B2" s="2"><v>12.5</v></c>');
        expect(sheet).toContain('<autoFilter ref="A1:B2"/>');
    });

    it('legt mehrere Tabellenblätter in der angegebenen Reihenfolge an', () => {
        const files = new Map(
            xlsxFiles([
                { name: 'Budgets', header: ['a'], rows: [[1]] },
                {
                    name: 'Wünsche',
                    header: ['b', 'c'],
                    rows: [
                        [2, 3],
                        [4, 5],
                    ],
                },
            ]),
        );
        const workbook = files.get('xl/workbook.xml')!;
        expect(workbook).toContain(
            '<sheet name="Budgets" sheetId="1" r:id="rId1"/><sheet name="Wünsche" sheetId="2" r:id="rId2"/>',
        );
        expect(workbook).toContain(`localSheetId="1" hidden="1">'Wünsche'!$A$1:$B$3`);
        expect(files.get('xl/_rels/workbook.xml.rels')).toContain(
            'Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles"',
        );
        expect(files.get('[Content_Types].xml')).toContain('/xl/worksheets/sheet2.xml');
        expect(files.get('xl/worksheets/sheet2.xml')).toContain('<autoFilter ref="A1:B3"/>');
    });

    it('erzeugt ein gültiges ZIP-Archiv', () => {
        const bytes = toXlsx({ name: 'x', header: ['a'], rows: [[1]] });
        expect([...bytes.slice(0, 4)]).toEqual([0x50, 0x4b, 0x03, 0x04]);
        const view = new DataView(bytes.buffer);
        expect(view.getUint32(bytes.length - 22, true)).toBe(0x06054b50);
        expect(view.getUint16(bytes.length - 12, true)).toBe(6);
    });
});
