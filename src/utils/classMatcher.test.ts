import test from 'node:test';
import assert from 'node:assert/strict';
import * as XLSX from 'xlsx';
import {
  formatMatchedOutputList,
  matchClassWithPresent,
  normalizePersonName,
  parseClassRosterText,
  parseClassRosterWorkbook,
  parsePresentText,
} from './classMatcher';

test('normalizePersonName handles Last, First and Meet suffixes', () => {
  assert.equal(normalizePersonName('Patel, Aarav'), 'aarav patel');
  assert.equal(normalizePersonName('Hrishiraj Nagawade (You)'), 'hrishiraj nagawade');
  assert.equal(normalizePersonName('Dr. Maya Lin'), 'maya lin');
});

test('parseClassRosterText parses Markdown checklists, tables, and plain lists', () => {
  const md = `
# CS-304 Students
- [ ] Aarav Patel (CS01)
- [x] **Maya Lin** <maya@uni.edu>
- [ ] CS02 | Prof. Ananya Kulkarni | prof.kulkarni@uni.edu
| Roll | Name | Email |
| --- | --- | --- |
| CS03 | Liam O'Connor | liam@uni.edu |
| CS04 | Rohan Verma | rohan@uni.edu |
  `;

  const students = parseClassRosterText(md);
  assert.equal(students.length, 5);
  assert.equal(students[0].name, 'Aarav Patel (CS01)');
  assert.equal(students[1].name, 'Maya Lin');
  assert.equal(students[1].email, 'maya@uni.edu');
  assert.equal(students[2].rollNo, 'CS02');
  assert.equal(students[2].name, 'Prof. Ananya Kulkarni');
  assert.equal(students[2].email, 'prof.kulkarni@uni.edu');
  assert.equal(students[3].rollNo, 'CS03');
  assert.equal(students[3].name, "Liam O'Connor");
  assert.equal(students[4].name, 'Rohan Verma');
});

test('parseClassRosterWorkbook reads Excel (.xlsx) class lists accurately', () => {
  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.json_to_sheet([
    { 'Roll No': '101', 'Student Name': 'Bhavya Jain', Email: 'bhavya@uni.edu' },
    { 'Roll No': '102', 'Student Name': 'Dipak Mali', Email: 'dipak@uni.edu' },
  ]);
  XLSX.utils.book_append_sheet(wb, ws, 'Students');
  const buf = XLSX.write(wb, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer;

  const parsed = parseClassRosterWorkbook(buf);
  assert.equal(parsed.length, 2);
  assert.equal(parsed[0].rollNo, '101');
  assert.equal(parsed[0].name, 'Bhavya Jain');
  assert.equal(parsed[1].name, 'Dipak Mali');
});

test('matchClassWithPresent marks exact, reordered, fuzzy, absent, and guest attendees', () => {
  const classList = parseClassRosterText(
    'Aarav Patel\nPatel, Sneha\nMaya Lin\nRohan Verma'
  );
  const presentList = parsePresentText(
    '1. Aarav Patel (12m)\n2. Sneha Patel (40m)\n3. Maya S. Lin\n4. Guest Speaker'
  );

  const result = matchClassWithPresent(classList, presentList);
  assert.equal(result.stats.totalStudents, 4);
  assert.equal(result.stats.presentCount, 3);
  assert.equal(result.stats.absentCount, 1);
  assert.equal(result.stats.attendanceRatePct, 75);
  assert.equal(result.stats.unmatchedCount, 1);

  assert.equal(result.rows[0].isPresent, true);
  assert.equal(result.rows[0].confidence, 'Exact');

  assert.equal(result.rows[1].isPresent, true);
  assert.equal(result.rows[1].confidence, 'Exact');

  assert.equal(result.rows[2].isPresent, true);
  assert.equal(result.rows[2].confidence, 'Fuzzy');

  assert.equal(result.rows[3].isPresent, false);
  assert.equal(result.rows[3].confidence, 'None');

  assert.equal(result.unmatchedPresent[0].name, 'Guest Speaker');

  const mdOut = formatMatchedOutputList(result.rows, 'markdown_checklist');
  assert.match(mdOut, /- \[x\] Aarav Patel/);
  assert.match(mdOut, /- \[ \] Rohan Verma/);
});
