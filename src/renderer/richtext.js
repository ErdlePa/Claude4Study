// Turns text with $inline$ and $$display$$ LaTeX into HTML using KaTeX.
(function () {
  function escapeHtml(s) {
    return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  }

  function renderMath(tex, display) {
    try {
      return katex.renderToString(tex, { displayMode: display, throwOnError: false, output: "html" });
    } catch {
      return escapeHtml(display ? `$$${tex}$$` : `$${tex}$`);
    }
  }

  // Splits on $$...$$ first, then $...$ (a "\$" stays a literal dollar sign).
  function richTextToHtml(text) {
    const out = [];
    const re = /\$\$([\s\S]+?)\$\$|(?<!\\)\$((?:\\\$|[^$])+?)\$/g;
    let last = 0;
    let m;
    while ((m = re.exec(text))) {
      out.push(escapeHtml(text.slice(last, m.index)).replace(/\\\$/g, "$"));
      out.push(m[1] !== undefined ? renderMath(m[1], true) : renderMath(m[2], false));
      last = re.lastIndex;
    }
    out.push(escapeHtml(text.slice(last)).replace(/\\\$/g, "$"));
    return out.join("");
  }

  window.richTextToHtml = richTextToHtml;
})();
