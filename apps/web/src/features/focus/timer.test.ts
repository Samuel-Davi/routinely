import { formatMinutes, formatTimer } from './timer';

describe('timer formatting', () => {
  it('shows mm:ss rounded up', () => {
    expect(formatTimer(25 * 60_000)).toBe('25:00');
    expect(formatTimer(90_500)).toBe('01:31');
    expect(formatTimer(400)).toBe('00:01');
    expect(formatTimer(0)).toBe('00:00');
    expect(formatTimer(-5)).toBe('00:00');
  });

  it('shows minutes and hours', () => {
    expect(formatMinutes(40)).toBe('40 min');
    expect(formatMinutes(60)).toBe('1h');
    expect(formatMinutes(95)).toBe('1h35');
  });
});
