import type { Config } from "tailwindcss";

export default {
  darkMode: "class",
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    extend: {
      colors: {
        // Night: the friendly dark of the design language (see DESIGN.md).
        // Values live in kids-theme.css, so the campfire shell can give the same classes its own browns.
        brand: {
          50: "rgb(var(--brand-50) / <alpha-value>)",
          100: "rgb(var(--brand-100) / <alpha-value>)",
          200: "rgb(var(--brand-200) / <alpha-value>)",
          300: "rgb(var(--brand-300) / <alpha-value>)",
          400: "rgb(var(--brand-400) / <alpha-value>)",
          500: "rgb(var(--brand-500) / <alpha-value>)",
          600: "rgb(var(--brand-600) / <alpha-value>)",
          700: "rgb(var(--brand-700) / <alpha-value>)",
          800: "rgb(var(--brand-800) / <alpha-value>)",
          900: "rgb(var(--brand-900) / <alpha-value>)",
        },
        // Flame: Shyraq's colours, for the main action and for rewards.
        flame: {
          100: "#ffe9b0",
          300: "#ffc933",
          500: "#ff8a1f",
          700: "#d4520a",
          800: "#b0400a",
        },
        amber: {
          400: "#ffc24b",
          500: "#f5a623",
          600: "#b86a00",
        },
        paper: {
          DEFAULT: "#fff5e3",
          card: "#fffdf8",
          ink: "#24193f",
          muted: "#5f5478",
        },
        ink: {
          DEFAULT: "var(--ink)",
          soft: "var(--muted)",
          faint: "var(--muted)",
        },
      },
      fontFamily: {
        display: ["var(--font-display)"],
        sans: ["var(--font-system)"],
      },
      borderRadius: {
        xl: "0.75rem",
        "2xl": "1.125rem",
        "3xl": "1.75rem",
      },
      boxShadow: {
        soft: "0 3px 0 var(--line-deep)",
        card: "0 4px 0 var(--line-deep)",
        lift: "0 6px 0 var(--line-deep)",
        page: "0 18px 40px -18px rgba(44,29,82,0.38)",
      },
      keyframes: {
        "toast-in": {
          from: { opacity: "0", transform: "translateY(-14px) scale(0.96)" },
          to: { opacity: "1", transform: "translateY(0) scale(1)" },
        },
        "fade-up": {
          from: { opacity: "0", transform: "translateY(10px)" },
          to: { opacity: "1", transform: "translateY(0)" },
        },
        "pop": {
          "0%": { transform: "scale(0.9)" },
          "60%": { transform: "scale(1.03)" },
          "100%": { transform: "scale(1)" },
        },
        "float": {
          "0%,100%": { transform: "translateY(0)" },
          "50%": { transform: "translateY(-6px)" },
        },
      },
      animation: {
        "toast-in": "toast-in 300ms cubic-bezier(0.16,1,0.3,1)",
        "fade-up": "fade-up 500ms cubic-bezier(0.16,1,0.3,1) both",
        pop: "pop 350ms cubic-bezier(0.16,1,0.3,1)",
        float: "float 4s ease-in-out infinite",
      },
    },
  },
  plugins: [],
} satisfies Config;
