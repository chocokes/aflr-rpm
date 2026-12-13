import { describe, expect, it } from 'vitest';
import { expressionForIntent, inferIntent } from './expressions';

describe('inferIntent', () => {
  it('recognises conversational intents deterministically', () => {
    expect(inferIntent('Hi, Anne! Welcome back.')).toBe('greeting');
    expect(inferIntent('Correct! That is the answer.')).toBe('correct');
    expect(inferIntent('Not quite. The answer is B.')).toBe('incorrect');
    expect(inferIntent('Congratulations, you passed!')).toBe('celebration');
    expect(inferIntent('Which theory do you want to review next?')).toBe('question');
    expect(inferIntent('Reliability refers to the consistency of a measure.')).toBe('explanation');
    expect(inferIntent('Hmm, let me think about that.')).toBe('thinking');
    expect(inferIntent('Okay.')).toBe('neutral');
    expect(inferIntent('Hi, Anne! Welcome back.')).toBe(inferIntent('Hi, Anne! Welcome back.'));
  });
  it('uses the context hint, but distress language always gets concern', () => {
    expect(inferIntent('Here is the explanation.', 'correct')).toBe('correct');
    expect(inferIntent('If you feel hopeless, please reach out to someone.', 'celebration')).toBe('concern');
  });
});

describe('intent → expression', () => {
  it('follows the specification', () => {
    expect(expressionForIntent('greeting')).toBe('friendly');
    expect(expressionForIntent('correct')).toBe('happy');
    expect(expressionForIntent('incorrect')).toBe('encouraging');
    expect(expressionForIntent('explanation')).toBe('explaining');
    expect(expressionForIntent('thinking')).toBe('thinking');
    expect(expressionForIntent('concern')).toBe('concerned');
    expect(expressionForIntent('celebration')).toBe('excited');
    expect(expressionForIntent('question')).toBe('curious');
    expect(expressionForIntent('surprise')).toBe('surprised');
  });
});
