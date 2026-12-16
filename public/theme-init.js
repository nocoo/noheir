try {
  const theme = localStorage.getItem("theme");
  const dark =
    theme === "dark" ||
    (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  document.documentElement.classList.toggle("dark", dark);
  document.documentElement.classList.toggle("light", !dark);
  document.documentElement.dataset.mode = dark ? "dark" : "light";
  if (localStorage.getItem("colorScheme") === "swapped") {
    document.documentElement.classList.add("color-scheme-swapped");
  }
} catch {}
