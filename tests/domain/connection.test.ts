import { afterEach, describe, expect, it } from 'vitest';
import { connectionState, newListenerId, OFFLINE_GRACE_MS, removeListener, reportListener, resetConnection } from '../../src/firebase/connection';

describe('connection state', () => {
  afterEach(resetConnection);
  it('is ok while listeners reach the server', () => {
    reportListener(newListenerId(), 'server');
    expect(connectionState()).toBe('ok');
  });
  it('allows a short cache period, then reports offline', () => {
    const id = newListenerId();
    reportListener(id, 'cache');
    expect(connectionState()).toBe('ok');
    expect(connectionState(Date.now() + OFFLINE_GRACE_MS + 1)).toBe('offline');
    reportListener(id, 'server');
    expect(connectionState(Date.now() + OFFLINE_GRACE_MS + 1)).toBe('ok');
  });
  it('reports a listener error until that listener goes away', () => {
    const id = newListenerId();
    reportListener(id, 'error');
    expect(connectionState()).toBe('error');
    removeListener(id);
    expect(connectionState()).toBe('ok');
  });
});
