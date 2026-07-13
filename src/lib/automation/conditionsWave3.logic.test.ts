import { describe, it, expect } from 'vitest';
import {
  decideSlaWaiting,
  decideConversationIdle,
  decideUnreadAging,
  decideReturning,
  decideHasOpenTask,
} from '../../../supabase/functions/automation-executor/_logic.ts';

const NOW_MS = new Date('2026-07-09T12:00:00Z').getTime();
const minsAgo = (m: number) => new Date(NOW_MS - m * 60000).toISOString();

describe('101-03 puras (Conversa/SLA/Inbox)', () => {
  describe('decideSlaWaiting (#11)', () => {
    it('breached quando waiting_since excede o limite e sem 1a resposta', () => {
      const r = decideSlaWaiting({ firstReplyAt: null, waitingSince: minsAgo(60), amount: 15, unit: 'minutes', nowMs: NOW_MS });
      expect(r).toEqual({ breached: true, reason: 'breached' });
    });
    it('within quando ainda nao excedeu o limite', () => {
      const r = decideSlaWaiting({ firstReplyAt: null, waitingSince: minsAgo(5), amount: 15, unit: 'minutes', nowMs: NOW_MS });
      expect(r).toEqual({ breached: false, reason: 'within' });
    });
    it('edge: firstReplyAt setado => already_replied (nunca breached)', () => {
      const r = decideSlaWaiting({ firstReplyAt: minsAgo(120), waitingSince: minsAgo(60), amount: 15, unit: 'minutes', nowMs: NOW_MS });
      expect(r).toEqual({ breached: false, reason: 'already_replied' });
    });
    it('edge: waitingSince nulo => not_waiting', () => {
      const r = decideSlaWaiting({ firstReplyAt: null, waitingSince: null, amount: 15, unit: 'minutes', nowMs: NOW_MS });
      expect(r).toEqual({ breached: false, reason: 'not_waiting' });
    });
  });

  describe('decideConversationIdle (#12)', () => {
    it('idle quando last_message_at excede o limite', () => {
      const r = decideConversationIdle(minsAgo(90), 60, 'minutes', NOW_MS);
      expect(r).toEqual({ idle: true, reason: 'idle' });
    });
    it('active quando dentro do limite', () => {
      const r = decideConversationIdle(minsAgo(10), 60, 'minutes', NOW_MS);
      expect(r).toEqual({ idle: false, reason: 'active' });
    });
    it('edge: last_message_at nulo => no_last_message', () => {
      const r = decideConversationIdle(null, 60, 'minutes', NOW_MS);
      expect(r).toEqual({ idle: false, reason: 'no_last_message' });
    });
  });

  describe('decideUnreadAging (#13)', () => {
    it('aging quando is_read=false e passou do limite', () => {
      const r = decideUnreadAging(false, 0, minsAgo(60), 30, 'minutes', NOW_MS);
      expect(r).toEqual({ aging: true, reason: 'aging' });
    });
    it('aging quando unread_count>0 mesmo com is_read=true e passou do limite', () => {
      const r = decideUnreadAging(true, 3, minsAgo(60), 30, 'minutes', NOW_MS);
      expect(r).toEqual({ aging: true, reason: 'aging' });
    });
    it('edge: is_read=true e unread_count=0 => read (nunca aging)', () => {
      const r = decideUnreadAging(true, 0, minsAgo(60), 30, 'minutes', NOW_MS);
      expect(r).toEqual({ aging: false, reason: 'read' });
    });
    it('edge: last_message_at nulo com unread => no_last_message', () => {
      const r = decideUnreadAging(false, 1, null, 30, 'minutes', NOW_MS);
      expect(r).toEqual({ aging: false, reason: 'no_last_message' });
    });
  });

  describe('decideReturning (#10)', () => {
    it('returning quando count > threshold', () => {
      expect(decideReturning(3, 1)).toEqual({ returning: true });
    });
    it('first_time quando count <= threshold', () => {
      expect(decideReturning(1, 1)).toEqual({ returning: false });
    });
  });

  describe('decideHasOpenTask (#14)', () => {
    it('hasOpen quando openCount > 0', () => {
      expect(decideHasOpenTask(2)).toEqual({ hasOpen: true });
    });
    it('sem tarefa aberta quando openCount = 0', () => {
      expect(decideHasOpenTask(0)).toEqual({ hasOpen: false });
    });
  });
});
