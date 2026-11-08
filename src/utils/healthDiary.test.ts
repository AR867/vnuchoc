import test from 'node:test';
import assert from 'node:assert/strict';
import {
  validateBloodPressureInput,
  classifyBloodPressure,
  calculateHealthSummary,
  computeLineChartGeometry,
  getInitialBloodPressureEntries,
  getInitialMedicationReminders,
  parseStoredBloodPressureEntries,
  parseStoredMedicationReminders,
  getNextPendingMedication,
  computeBloodPressureDelta,
  getTodayDateKey,
} from './healthDiary.ts';

test('validateBloodPressureInput validates normal and invalid values', () => {
  const valid = validateBloodPressureInput('125', '80', '72');
  assert.equal(valid.valid, true);
  assert.equal(valid.systolic, 125);
  assert.equal(valid.diastolic, 80);
  assert.equal(valid.pulse, 72);

  const empty = validateBloodPressureInput('', '80', '70');
  assert.equal(empty.valid, false);
  assert.ok(empty.error?.includes('укажите верхнее и нижнее'));

  const inverted = validateBloodPressureInput('80', '120', '70');
  assert.equal(inverted.valid, false);
  assert.ok(inverted.error?.includes('больше нижнего'));

  const outOfRange = validateBloodPressureInput('310', '80', '70');
  assert.equal(outOfRange.valid, false);
});

test('classifyBloodPressure categorizes blood pressure readings accurately', () => {
  assert.equal(classifyBloodPressure(122, 78).level, 'normal');
  assert.equal(classifyBloodPressure(135, 85).level, 'elevated');
  assert.equal(classifyBloodPressure(150, 95).level, 'high');
  assert.equal(classifyBloodPressure(185, 112).level, 'critical');
  assert.equal(classifyBloodPressure(88, 55).level, 'low');
});

test('calculateHealthSummary computes averages and latest reading', () => {
  const entries = getInitialBloodPressureEntries();
  const summary = calculateHealthSummary(entries, 7);
  assert.equal(summary.count, 6);
  assert.equal(summary.latest?.id, 'bp-seed-6');
  assert.ok(summary.avgSystolic >= 120 && summary.avgSystolic <= 140);
  assert.ok(summary.avgDiastolic >= 75 && summary.avgDiastolic <= 90);
});

test('computeLineChartGeometry produces valid SVG polyline coordinates', () => {
  const entries = getInitialBloodPressureEntries();
  const chart = computeLineChartGeometry(entries, 7, 680, 260);
  assert.equal(chart.points.length, 6);
  // Chronological order: oldest on left, newest on right
  assert.equal(chart.points[0].entry.id, 'bp-seed-1');
  assert.equal(chart.points[5].entry.id, 'bp-seed-6');
  assert.ok(chart.points[0].x < chart.points[5].x);
  // Higher systolic pressure has smaller SVG Y coordinate (higher on chart)
  for (const pt of chart.points) {
    assert.ok(pt.ySystolic < pt.yDiastolic);
  }
  assert.equal(chart.systolicPolyline.split(' ').length, 6);
  assert.equal(chart.diastolicPolyline.split(' ').length, 6);
});

test('parseStoredBloodPressureEntries and parseStoredMedicationReminders safely handle corrupted JSON', () => {
  const fallbackBp = parseStoredBloodPressureEntries('{corrupted');
  assert.equal(fallbackBp.length, 6);

  const fallbackMeds = parseStoredMedicationReminders('null');
  assert.equal(fallbackMeds.length, 3);
});

test('getNextPendingMedication returns earliest untaken medication for today', () => {
  const today = getTodayDateKey();
  const meds = getInitialMedicationReminders();
  const next = getNextPendingMedication(meds, today);
  assert.ok(next);
  assert.equal(next?.id, 'med-seed-2');
  assert.equal(next?.time, '14:00');
});

test('computeBloodPressureDelta calculates difference between latest two readings', () => {
  const entries = getInitialBloodPressureEntries();
  const delta = computeBloodPressureDelta(entries);
  assert.equal(delta.hasPrevious, true);
  // bp-seed-6 (126/80, 71) vs bp-seed-5 (124/79, 70)
  assert.equal(delta.systolicDiff, 2);
  assert.equal(delta.diastolicDiff, 1);
  assert.equal(delta.pulseDiff, 1);
});

