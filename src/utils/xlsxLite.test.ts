import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import { buildXlsxBytes } from './xlsxLite';

test('buildXlsxBytes produces a valid .xlsx workbook readable by SheetJS', () => {
  const bytes = buildXlsxBytes('Attendance List', [
    ['#', 'Member Name', 'Role', 'Duration (min)'],
    [1, 'Prof. Ananya Kulkarni', 'Host', 42],
    [2, 'Aarav Patel & Co', 'Participant', 38],
  ]);

  const workbook = XLSX.read(bytes, { type: 'array' });
  assert.deepEqual(workbook.SheetNames, ['Attendance List']);
  const rows = XLSX.utils.sheet_to_json<Array<string | number>>(
    workbook.Sheets['Attendance List'],
    { header: 1 }
  );

  assert.equal(rows.length, 3);
  assert.deepEqual(rows[0], ['#', 'Member Name', 'Role', 'Duration (min)']);
  assert.deepEqual(rows[1], [1, 'Prof. Ananya Kulkarni', 'Host', 42]);
  assert.deepEqual(rows[2], [2, 'Aarav Patel & Co', 'Participant', 38]);
});
