import { describe, expect, it } from 'vitest';
import { CliError, HELP, parseCommand, tokenize } from '../../../src/ros/cli/parse';

describe('tokenize', () => {
  it('splits on spaces and keeps quoted text together', () => {
    expect(tokenize(`ros2 topic pub /t std_msgs/String "{data: 'hi there'}"`))
      .toEqual(['ros2', 'topic', 'pub', '/t', 'std_msgs/String', "{data: 'hi there'}"]);
    expect(tokenize(`a 'b "c"' ""`)).toEqual(['a', 'b "c"', '']);
  });

  it('reports an unterminated quote', () => {
    expect(() => tokenize('ros2 topic echo "/x')).toThrow(new CliError('unterminated quote: "'));
  });
});

describe('parseCommand', () => {
  it('parses commands, arguments and flags', () => {
    expect(parseCommand('ros2 topic list -t')).toEqual({ group: 'topic', verb: 'list', args: [], flags: { 'show-types': true } });
    expect(parseCommand('ros2 topic echo /joint_states --once'))
      .toEqual({ group: 'topic', verb: 'echo', args: ['/joint_states'], flags: { once: true } });
    expect(parseCommand('ros2 topic pub -r 5 /t std_msgs/String "{data: x}"'))
      .toEqual({ group: 'topic', verb: 'pub', args: ['/t', 'std_msgs/String', '{data: x}'], flags: { rate: '5' } });
    expect(parseCommand('ros2 action send_goal /a t/A "{}" -f')).toMatchObject({ flags: { feedback: true } });
    expect(parseCommand('ros2 param set /n p -0.5')).toMatchObject({ args: ['/n', 'p', '-0.5'] });
  });

  it('returns help and null for empty lines', () => {
    expect(parseCommand('ros2')).toBe('help');
    expect(parseCommand('ros2 --help')).toBe('help');
    expect(parseCommand('   ')).toBeNull();
    expect(HELP).toContain('ros2 topic echo <topic> [--once]');
  });

  it('explains what is wrong', () => {
    expect(() => parseCommand('ls -l')).toThrow('ls: command not found. Only ros2 commands work here (type ros2 for the list).');
    expect(() => parseCommand('ros2 bag record')).toThrow('ros2 bag record is not available in the browser.');
    expect(() => parseCommand('ros2 topic echo')).toThrow('usage: ros2 topic echo <topic> [--once]');
    expect(() => parseCommand('ros2 topic list --all')).toThrow('unrecognized argument: --all');
    expect(() => parseCommand('ros2 topic pub /t T -r')).toThrow('-r needs a value');
  });
});
