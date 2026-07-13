import { describe, it, expect } from 'vitest';
import {
  messageCountReached, inboundStreakFromLatest, unansweredStreakReached,
  lastOutboundIsFailed, repliedAfterTemplate, frequencyCapReached, contactInActiveCampaign,
} from '../../../supabase/functions/automation-executor/_logic.ts';

describe('#15 messageCountReached', () => {
  it('atinge / nao atinge / edge zero', () => {
    expect(messageCountReached(5, 3)).toBe(true);
    expect(messageCountReached(3, 3)).toBe(true);
    expect(messageCountReached(2, 3)).toBe(false);
    expect(messageCountReached(0, 1)).toBe(false);
  });
});

describe('#16 inbound streak', () => {
  it('corrida de in do mais recente', () => {
    expect(inboundStreakFromLatest(['in', 'in', 'out', 'in'])).toBe(2);
    expect(inboundStreakFromLatest(['out', 'in'])).toBe(0);
    expect(inboundStreakFromLatest(['in', 'in', 'in'])).toBe(3);
    expect(inboundStreakFromLatest([])).toBe(0);
  });
  it('threshold', () => {
    expect(unansweredStreakReached(['in', 'in', 'out'], 2)).toBe(true);
    expect(unansweredStreakReached(['in', 'out'], 2)).toBe(false);
  });
});

describe('#18 lastOutboundIsFailed', () => {
  it('failed / outro / ausente', () => {
    expect(lastOutboundIsFailed('failed')).toBe(true);
    expect(lastOutboundIsFailed('delivered')).toBe(false);
    expect(lastOutboundIsFailed(null)).toBe(false);
  });
});

describe('#19 repliedAfterTemplate', () => {
  it('depois / antes / ausente', () => {
    expect(repliedAfterTemplate('2026-07-01T10:00:00Z', '2026-07-01T11:00:00Z')).toBe(true);
    expect(repliedAfterTemplate('2026-07-01T11:00:00Z', '2026-07-01T10:00:00Z')).toBe(false);
    expect(repliedAfterTemplate(null, '2026-07-01T11:00:00Z')).toBe(false);
    expect(repliedAfterTemplate('2026-07-01T10:00:00Z', null)).toBe(false);
  });
});

describe('#21 frequencyCapReached (atual conta)', () => {
  it('dentro / excedeu / teto zero', () => {
    expect(frequencyCapReached(1, 1)).toBe(false);
    expect(frequencyCapReached(2, 1)).toBe(true);
    expect(frequencyCapReached(3, 3)).toBe(false);
    expect(frequencyCapReached(4, 3)).toBe(true);
    expect(frequencyCapReached(1, 0)).toBe(true);
  });
});

describe('#26 contactInActiveCampaign', () => {
  it('tem / nao tem', () => {
    expect(contactInActiveCampaign(0)).toBe(false);
    expect(contactInActiveCampaign(1)).toBe(true);
    expect(contactInActiveCampaign(5)).toBe(true);
  });
});
