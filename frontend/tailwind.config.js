/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  corePlugins: {
    preflight: false,
  },
  theme: {
    extend: {
      colors: {
        wardrobe: {
          ivory: "#FAF7F2",
          blush: "#E3B7AF",
          accent: "#C08D76",
          deep: "#A9745E",
          ink: "#26211E",
        },
      },
    },
  },
  plugins: [],
};
