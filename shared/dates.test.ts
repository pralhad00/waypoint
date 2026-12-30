import { describe, it, expect } from 'vitest';
import { todayISO, addDays, studyDaysInRange } from './dates';

describe('dates', () => {
  describe('todayISO', () => {
    it('returns a valid ISODate string', () => {
      const result = todayISO();
      expect(result).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    });
  });

  describe('addDays', () => {
    it('adds positive days', () => {
      expect(addDays('2025-01-15', 5)).toBe('2025-01-20');
    });

    it('subtracts days with negative n', () => {
      expect(addDays('2025-01-15', -5)).toBe('2025-01-10');
    });

    it('handles month boundaries', () => {
      expect(addDays('2025-01-30', 3)).toBe('2025-02-02');
    });

    it('handles year boundaries', () => {
      expect(addDays('2024-12-30', 3)).toBe('2025-01-02');
    });

    it('handles leap year', () => {
      expect(addDays('2024-02-28', 1)).toBe('2024-02-29');
      expect(addDays('2024-02-29', 1)).toBe('2024-03-01');
    });
  });

  describe('studyDaysInRange', () => {
    it('counts inclusive calendar days', () => {
      expect(studyDaysInRange('2025-01-10', '2025-01-15')).toBe(6);
    });

    it('returns 0 when start > end', () => {
      expect(studyDaysInRange('2025-01-15', '2025-01-10')).toBe(0);
    });

    it('handles single day range', () => {
      expect(studyDaysInRange('2025-01-10', '2025-01-10')).toBe(1);
    });
  });
});
