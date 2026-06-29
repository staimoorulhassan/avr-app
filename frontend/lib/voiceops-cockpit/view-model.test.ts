import { describe, expect, it } from 'vitest';
import { getFailingComponentsCount, getTopFailure } from './view-model';

describe('voiceops cockpit view-model', () => {
  it('prioritizes exited containers over other failures', () => {
    const result = getTopFailure({
      stoppedAgentsCount: 2,
      exitedContainersCount: 3,
      callErrorCount: 4,
      vicidialConnected: true,
    });
    expect(result).toEqual({ key: 'containers', count: 3 });
  });

  it('returns vicidial failure when ViciDial is disconnected', () => {
    const result = getTopFailure({
      stoppedAgentsCount: 0,
      exitedContainersCount: 0,
      callErrorCount: 0,
      vicidialConnected: false,
    });
    expect(result).toEqual({ key: 'vicidial', count: 0 });
  });

  it('returns null when all systems healthy', () => {
    const result = getTopFailure({
      stoppedAgentsCount: 0,
      exitedContainersCount: 0,
      callErrorCount: 0,
      vicidialConnected: true,
    });
    expect(result).toBeNull();
  });

  it('computes failing component aggregate', () => {
    expect(
      getFailingComponentsCount({
        stoppedAgentsCount: 1,
        exitedContainersCount: 2,
        callErrorCount: 3,
      }),
    ).toBe(6);
  });
});
