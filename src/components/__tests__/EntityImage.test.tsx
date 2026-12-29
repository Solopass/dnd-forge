// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { EntityImage } from '../EntityImage';

describe('EntityImage', () => {
  it('renders a lazy image without referrer and shows the credit in the inspector size', () => {
    const { container } = render(<EntityImage src="https://a.com/x.png" name="Aboleth" size="inspector" artCredit="Art by Z" />);
    const img = container.querySelector('img');
    expect(img?.getAttribute('loading')).toBe('lazy');
    expect(img?.getAttribute('referrerpolicy')).toBe('no-referrer');
    expect(screen.getByText('Art by Z')).toBeTruthy();
  });

  it('falls back to the SVG icon when the picture fails to load (and initials in inspector)', () => {
    const { container } = render(<EntityImage src="https://a.com/broken.png" name="Blue Dragon" category="monster" />);
    fireEvent.error(container.querySelector('img') as HTMLImageElement);
    expect(container.querySelector('img')).toBeNull();
    const fallback = screen.getByRole('img', { name: 'Blue Dragon' });
    expect(fallback.querySelector('svg[data-icon="skull"]')).not.toBeNull();

    const insp = render(<EntityImage src="https://a.com/broken2.png" name="Blue Dragon" category="monster" size="inspector" />);
    fireEvent.error(insp.container.querySelector('img') as HTMLImageElement);
    expect(insp.container.textContent).toContain('BD');
    expect(insp.container.querySelector('svg[data-icon="skull"]')).not.toBeNull();
  });

  it('prefers an explicit built-in icon on compact sizes', () => {
    const { container } = render(<EntityImage src="https://a.com/x.png" icon="flame" name="Fireball" category="spell" size="thumb" />);
    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg[data-icon="flame"]')).not.toBeNull();
  });

  it('renders a custom image URL icon on compact sizes', () => {
    const { container } = render(<EntityImage src={undefined} icon="https://a.com/icon.png" name="Potion" size="badge" />);
    expect(container.querySelector('img')?.getAttribute('src')).toBe('https://a.com/icon.png');
  });

  it('opens a lightbox dialog on click for loaded inspector/portrait images', () => {
    const { container } = render(<EntityImage src="https://a.com/x.png" name="Owlbear" size="inspector" artCredit="Art by Y" />);
    const btn = container.querySelector('.entity-image__zoom-btn') as HTMLButtonElement;
    expect(btn).not.toBeNull();
    expect(btn.getAttribute('aria-label')).toBe('View larger image of Owlbear');
    expect(container.querySelector('dialog.entity-image__lightbox')).toBeNull();
    fireEvent.click(btn);
    expect(container.querySelector('dialog.entity-image__lightbox')).not.toBeNull();
  });

  it('renders nothing for a missing src and icon when hideWhenEmpty is set', () => {
    const { container } = render(<EntityImage src={undefined} name="X" hideWhenEmpty />);
    expect(container.firstChild).toBeNull();
  });
});
