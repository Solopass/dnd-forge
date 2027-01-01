import { describe, expect, it } from 'vitest';
import {
  advanceDowntimeProjects,
  bastionFacilityLimit,
  estimateScrollScribing,
  estimateTravelHours,
  rollBastionEvent,
  shouldTriggerBastionTurn,
} from '../downtime-rules';

describe('downtime-rules', () => {
  it('calculates travel hours and scroll scribing estimates', () => {
    expect(estimateTravelHours(12, 'normal', '2024')).toBe(4);
    expect(estimateTravelHours(-5, 'fast', '2024')).toBe(0);
    expect(estimateScrollScribing(1, '2024')).toEqual({ costGp: 25, days: 1 });
    expect(bastionFacilityLimit(4)).toBe(0);
    expect(bastionFacilityLimit(5)).toBe(2);
    expect(bastionFacilityLimit(17)).toBe(6);
  });

  it('rolls deterministic 2024 Bastion events across table ranges', () => {
    expect(rollBastionEvent(1).name).toBe('All Is Well');
    expect(rollBastionEvent(52).name).toBe('Attack');
    expect(rollBastionEvent(100).name).toBe('Treasure');
    expect(rollBastionEvent(999).roll).toBe(100);
    expect(rollBastionEvent(-5).roll).toBe(1);
  });

  it('detects 7-day Bastion turn boundaries accurately', () => {
    expect(shouldTriggerBastionTurn(6, 7)).toBe(true);
    expect(shouldTriggerBastionTurn(7, 8)).toBe(false);
    expect(shouldTriggerBastionTurn(1, 15)).toBe(true);
    expect(shouldTriggerBastionTurn(5, 5)).toBe(false);
    expect(shouldTriggerBastionTurn(10, 4)).toBe(false);
  });

  it('advances downtime projects and reports only newly completed ones', () => {
    const initial = [
      { id: 'p1', title: 'Craft Shield', daysDone: 2, daysTotal: 4 },
      { id: 'p2', title: 'Already Done', daysDone: 3, daysTotal: 3 },
      { id: 'p3', title: 'Scribe Scroll', daysDone: 0, daysTotal: 10 },
    ];

    const step1 = advanceDowntimeProjects(initial, 2);
    expect(step1.projects.map((p) => p.daysDone)).toEqual([4, 3, 2]);
    expect(step1.completed.map((p) => p.id)).toEqual(['p1']);

    const step2 = advanceDowntimeProjects(step1.projects, 3);
    expect(step2.projects.map((p) => p.daysDone)).toEqual([4, 3, 5]);
    expect(step2.completed).toEqual([]);

    const step3 = advanceDowntimeProjects(step2.projects, 0);
    expect(step3.completed).toEqual([]);
  });
});
