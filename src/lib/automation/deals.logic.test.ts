import { describe, it, expect } from 'vitest';
import { compareNumbers, aggregateValues, decideDealInStage, anyElapsedExceeds, anyWithinWindow } from '../../../supabase/functions/automation-executor/_logic.ts';
const NOW = Date.parse('2026-07-09T12:00:00Z'); // ms
const daysAgo = (d: number) => new Date(NOW - d * 86400000).toISOString();
describe('101-02 puras', () => {
  it('compareNumbers', () => { expect(compareNumbers(150,'greater_than',100)).toBe(true); expect(compareNumbers(100,'greater_than',100)).toBe(false); expect(compareNumbers(2,'greater_or_equal',2)).toBe(true); });
  it('aggregateValues+edge', () => { expect(aggregateValues([10,20,30],'sum')).toBe(60); expect(aggregateValues([10,20,30],'max')).toBe(30); expect(aggregateValues([],'sum')).toBe(0); expect(aggregateValues([NaN],'max')).toBe(0); });
  it('decideDealInStage', () => { expect(decideDealInStage(['s3','s1'],['s1','s2','s3'])).toBe('s1'); expect(decideDealInStage(['s9'],['s1'])).toBe('default'); expect(decideDealInStage([],['s1'])).toBe('default'); });
  it('anyElapsedExceeds', () => { expect(anyElapsedExceeds([daysAgo(10)],7,'days',NOW)).toBe(true); expect(anyElapsedExceeds([daysAgo(2)],7,'days',NOW)).toBe(false); expect(anyElapsedExceeds([null],7,'days',NOW)).toBe(false); });
  it('anyWithinWindow', () => { expect(anyWithinWindow([daysAgo(2)],7,'days',NOW)).toBe(true); expect(anyWithinWindow([daysAgo(30)],7,'days',NOW)).toBe(false); expect(anyWithinWindow([],7,'days',NOW)).toBe(false); });
});
