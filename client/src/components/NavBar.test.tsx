import '@testing-library/jest-dom/vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, test, expect, vi, beforeEach } from 'vitest';
import { NavBar } from './NavBar';

const renderNavBar = () => render(<MemoryRouter initialEntries={['/']}><NavBar /></MemoryRouter>);

describe('NavBar', () => {
  beforeEach(() => {
    Object.defineProperty(window, 'scrollY', {
      writable: true,
      configurable: true,
      value: 0,
    });
    // jsdom does not implement matchMedia, which framer-motion's
    // useReducedMotion reads. Default to "no reduced motion".
    Object.defineProperty(window, 'matchMedia', {
      writable: true,
      configurable: true,
      value: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    });
  });

  test('orders the bar: logo, Today, Dashboard, Settings centered, Add Course last', () => {
    renderNavBar();

    const links = screen.getAllByRole('link');
    expect(links.map((a) => a.getAttribute('href'))).toEqual([
      '/', // Waypoint logo
      '/', // Today
      '/dashboard',
      '/settings',
      '/add-course',
    ]);
    screen.getByRole('link', { name: /add course/i });
  });

  test('navigation landmark is sticky', () => {
    renderNavBar();
    expect(screen.getByRole('navigation').classList).toContain('sticky');
  });

  test('scroll wiring stays mounted and does not crash', () => {
    renderNavBar();
    const nav = screen.getByRole('navigation');

    window.scrollY = 150;
    fireEvent.scroll(window);
    expect(screen.getByRole('navigation')).toBe(nav);

    window.scrollY = 0;
    fireEvent.scroll(window);
    expect(screen.getByRole('navigation')).toBe(nav);
  });
});
