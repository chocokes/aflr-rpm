import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { Markdown } from './Markdown';

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

describe('Markdown', () => {
  it('puts a table in its own sideways-scrolling, focusable region, with a header row', () => {
    const out = html('Compare:\n\n| Theory | Stages | Key idea |\n|---|:---:|---|\n| Piaget | 4 | Schemas |\n| Vygotsky | — | ZPD |');
    expect(out).toContain('<div class="md-table" role="region"');
    expect(out).toContain('tabindex="0"');
    expect(out).toContain('aria-label="Table: Theory, Stages, Key idea (scrolls sideways when wide)"');
    const cell = (t: string) => `<span class="md-cell">${t}</span>`;
    expect(out).toContain(`<thead><tr><th scope="col">${cell('Theory')}</th><th scope="col">${cell('Stages')}</th><th scope="col">${cell('Key idea')}</th></tr></thead>`);
    expect(out).toContain(`<td>${cell('Vygotsky')}</td><td>${cell('—')}</td><td>${cell('ZPD')}</td>`);
    expect(out.match(/<tr>/g)).toHaveLength(3);
  });

  it('pads short table rows so every row has the same number of cells', () => {
    const out = html('| A | B | C |\n|---|---|---|\n| 1 | 2 |');
    expect(out).toContain('<td><span class="md-cell">1</span></td><td><span class="md-cell">2</span></td><td><span class="md-cell"></span></td>');
  });

  it('renders fenced code blocks as preformatted text, never as markup', () => {
    const out = html('Example:\n```\nconst x = "<b>not bold</b>";\n  indented\n```\nAfter.');
    expect(out).toContain('<pre class="md-pre" tabindex="0"><code>const x = &quot;&lt;b&gt;not bold&lt;/b&gt;&quot;;\n  indented</code></pre>');
    expect(out).toContain('<p>After.</p>');
    expect(out).not.toContain('<b>');
  });

  it('renders block quotes, rules, headings, lists and inline styles', () => {
    const out = html('## Memory tip\n> Remember **RAPID**\n> and *rest*.\n\n---\n- one\n+ two\n1. first\n2) second\nUse `ZPD` and __this__.');
    expect(out).toContain('<h3>Memory tip</h3>');
    expect(out).toContain('<blockquote><p>Remember <strong>RAPID</strong> and <em>rest</em>.</p></blockquote>');
    expect(out).toContain('<hr/>');
    expect(out).toContain('<ul><li>one</li><li>two</li></ul>');
    expect(out).toContain('<ol><li>first</li><li>second</li></ol>');
    expect(out).toContain('<code class="rounded bg-accent-soft px-1 text-[0.9em]">ZPD</code>');
    expect(out).toContain('<strong>this</strong>');
  });

  it('never injects HTML from the text', () => {
    const out = html('<img src=x onerror=alert(1)> **<script>alert(1)</script>**');
    expect(out).not.toMatch(/<img|<script/);
    expect(out).toContain('&lt;img src=x onerror=alert(1)&gt;');
  });

  it('does not hang on a line that looks like a table but is not one', () => {
    expect(html('| a | b\nnext line')).toBe('<div class="prose-lesson"><p>| a | b next line</p></div>');
  });
});
