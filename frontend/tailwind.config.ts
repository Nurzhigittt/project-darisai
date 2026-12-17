import type { Config } from "tailwindcss";

const config: Config = {
  darkMode: ["class", '[data-theme="dark"]'],
  content: ["./src/**/*.{ts,tsx,mdx}"],
  theme: {
    extend: {
      colors: {
        background: "rgb(var(--background-rgb) / <alpha-value>)",
        surface: "rgb(var(--surface-rgb) / <alpha-value>)",
        "surface-raised": "rgb(var(--surface-raised-rgb) / <alpha-value>)",
        foreground: "rgb(var(--foreground-rgb) / <alpha-value>)",
        primary: "rgb(var(--primary-rgb) / <alpha-value>)",
        "primary-foreground": "rgb(var(--primary-foreground-rgb) / <alpha-value>)",
        secondary: "rgb(var(--secondary-rgb) / <alpha-value>)",
        "primary-strong": "rgb(var(--primary-strong-rgb) / <alpha-value>)",
        "primary-soft": "rgb(var(--primary-soft-rgb) / <alpha-value>)",
        accent: "rgb(var(--accent-rgb) / <alpha-value>)",
        positive: "rgb(var(--positive-rgb) / <alpha-value>)",
        muted: "rgb(var(--muted-rgb) / <alpha-value>)",
        border: "rgb(var(--border-rgb) / <alpha-value>)",
        "ripple-low": "rgb(var(--ripple-low-rgb) / <alpha-value>)",
        "ripple-attention": "rgb(var(--ripple-attention-rgb) / <alpha-value>)",
        signal: "rgb(var(--signal-rgb) / <alpha-value>)",
        moment: "rgb(var(--moment-rgb) / <alpha-value>)",
        "moment-soft": "rgb(var(--moment-soft-rgb) / <alpha-value>)",
        "moment-ink": "rgb(var(--moment-ink-rgb) / <alpha-value>)",
        good: "rgb(var(--good-rgb) / <alpha-value>)",
        "good-soft": "rgb(var(--good-soft-rgb) / <alpha-value>)",
        "good-ink": "rgb(var(--good-ink-rgb) / <alpha-value>)",
        "neutral-soft": "rgb(var(--neutral-soft-rgb) / <alpha-value>)",
        "muted-strong": "rgb(var(--muted-strong-rgb) / <alpha-value>)",
        control: "rgb(var(--control-border-rgb) / <alpha-value>)",
        danger: "rgb(var(--danger-rgb) / <alpha-value>)",
        "danger-foreground": "rgb(var(--danger-foreground-rgb) / <alpha-value>)",
        "danger-soft": "rgb(var(--danger-soft-rgb) / <alpha-value>)",
        "good-fill": "rgb(var(--good-fill-rgb) / <alpha-value>)",
      },
      fontFamily: {
        // BRAND.md: Plex for interface and reading text; Geologica for headings, display,
        // navigation, the wordmark and codes read from a distance. No serif face.
        sans: ["IBM Plex Sans", "ui-sans-serif", "system-ui", "sans-serif"],
        display: ["Geologica", "ui-sans-serif", "system-ui", "sans-serif"],
      },
      boxShadow: {
        soft: "0 24px 70px -32px rgb(var(--shadow-color) / 0.28)",
        lift: "0 12px 32px -18px rgb(var(--shadow-color) / 0.35)",
      },
      borderRadius: {
        "4xl": "2rem",
      },
      keyframes: {
        breathe: {
          "0%, 100%": { transform: "scale(1)", opacity: "0.92" },
          "50%": { transform: "scale(1.018)", opacity: "1" },
        },
        ripple: {
          "0%": { transform: "scale(0.72)", opacity: "0.55" },
          "100%": { transform: "scale(1.5)", opacity: "0" },
        },
        "fade-up": {
          "0%": { transform: "translateY(8px)", opacity: "0" },
          "100%": { transform: "translateY(0)", opacity: "1" },
        },
        // A state's symbol arriving after a tap: the check after a signal, the question mark when ready again.
        pop: {
          "0%": { transform: "scale(0.6)", opacity: "0" },
          "100%": { transform: "scale(1)", opacity: "1" },
        },
      },
      animation: {
        breathe: "breathe 4.5s ease-in-out infinite",
        ripple: "ripple 2.4s ease-out infinite",
        "fade-up": "fade-up 450ms ease-out both",
        pop: "pop 260ms cubic-bezier(0.2, 0.9, 0.3, 1.2) both",
      },
    },
  },
  plugins: [],
};

export default config;
