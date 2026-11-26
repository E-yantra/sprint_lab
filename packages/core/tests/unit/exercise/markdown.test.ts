import { describe, expect, it } from 'vitest';
import { renderMarkdown } from '../../../src/exercise/markdown';

const resolve = (p: string) => new URL(p, 'https://lab.test/exercises/01/').href;
const render = (md: string) => renderMarkdown(md, resolve);
const FENCE = '`'.repeat(3);

describe('renderMarkdown', () => {
  it('shows an image from another website as a link with a note: the isolated page cannot load it', () => {
    const html = render('![robot](https://example.com/robot.png)');
    expect(html).not.toContain('<img');
    expect(html).toContain('<span class="blocked-image">');
    expect(html).toContain('<a href="https://example.com/robot.png" target="_blank" rel="noopener noreferrer">robot</a>');
    expect(html).toContain('images from other websites cannot be shown here');
  });

  it('renders headings, lists and emphasis', () => {
    const html = render('## Goal\n\n1. Move **Base**\n');
    expect(html).toContain('<h2>Goal</h2>');
    expect(html).toContain('<li>Move <strong>Base</strong></li>');
  });

  it('escapes block-level raw HTML instead of rendering it', () => {
    const html = render('<script>alert(1)</script>\n');
    expect(html).not.toContain('<script');
    expect(html).toContain('&lt;script&gt;');
  });

  it('escapes inline raw HTML', () => {
    const html = render('hello <b onclick="x()">hi</b>');
    expect(html).not.toContain('<b');
    expect(html).toContain('&lt;b onclick=');
  });

  it('drops javascript: links but keeps their text', () => {
    const html = render('[click](javascript:alert(1))');
    expect(html).not.toContain('href');
    expect(html).toContain('click');
  });

  it('drops javascript: links hidden with tabs or mixed case', () => {
    const html = render('[a](<java\tscript:alert(1)>) [b](JaVaScRiPt:alert(1))');
    expect(html).not.toMatch(/href/i);
  });

  it('drops data: images and keeps the alt text', () => {
    const html = render('![chart](data:image/svg+xml;base64,PHN2Zz4=)');
    expect(html).not.toContain('<img');
    expect(html).toContain('chart');
  });

  it('resolves relative images against the exercise folder', () => {
    expect(render('![joint map](joints.png)')).toContain(
      '<img src="https://lab.test/exercises/01/joints.png" alt="joint map">',
    );
  });

  it('opens external links in a new tab', () => {
    expect(render('[MuJoCo](https://mujoco.org)')).toContain(
      '<a href="https://mujoco.org" target="_blank" rel="noopener noreferrer">MuJoCo</a>',
    );
  });

  it('never turns a link into a blob: URL (a dropped SVG opened as a page would run its script)', () => {
    const dropped = (p: string) => `blob:https://lab.test/${p}`;
    const html = renderMarkdown('[diagram](diagram.svg)', dropped);
    expect(html).not.toContain('href');
    expect(html).toContain('diagram');
  });

  it('still shows dropped images through blob: URLs (img never runs SVG script)', () => {
    const dropped = (p: string) => `blob:https://lab.test/${p}`;
    expect(renderMarkdown('![map](map.svg)', dropped)).toContain('<img src="blob:https://lab.test/map.svg"');
  });

  it('keeps in-page anchors', () => {
    expect(render('[top](#goal)')).toContain('<a href="#goal">top</a>');
  });

  it('shows tagged code fences as plain code (Part 2 tags are reserved)', () => {
    const html = render(`${FENCE}python starter\nprint("hi")\n${FENCE}\n`);
    expect(html).toContain('<pre><code class="language-python">');
    expect(html).toContain('print(&quot;hi&quot;)');
  });
});
