/** @type {import('tailwindcss').Config} */
export default {
  content: ["./index.html", "./src/**/*.{js,ts,jsx,tsx}"],
  theme: {
    extend: {
      colors: {
        soneium: {
          dark: "#090B10",
          card: "#121622",
          border: "#22293E",
          accent: "#6366F1",
          cyan: "#06B6D4",
        },
      },
    },
  },
  plugins: [],
};
