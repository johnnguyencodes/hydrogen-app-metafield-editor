import { describe, it, expect } from 'vitest';
import { renderMarkdown } from './markdown.js';

describe('renderMarkdown', () => {
  it('renders emphasis', () => {
    expect(renderMarkdown('*Euphorbia*')).toContain('<em>Euphorbia</em>');
  });

  it('renders links', () => {
    expect(renderMarkdown('[Llifle](https://www.llifle.com)')).toContain(
      '<a href="https://www.llifle.com">Llifle</a>'
    );
  });

  it('passes inline HTML through unchanged', () => {
    expect(renderMarkdown('<span class="x">hi</span>')).toContain(
      '<span class="x">hi</span>'
    );
  });

  it('passes raw HTML blocks through without double wrapping or escaping', () => {
    expect(renderMarkdown('<p>Already HTML</p>')).toBe('<p>Already HTML</p>');
  });

  it('returns an empty string for empty input', () => {
    expect(renderMarkdown('')).toBe('');
  });
});
