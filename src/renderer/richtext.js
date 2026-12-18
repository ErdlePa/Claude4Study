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

  // KaTeX errors in a text (empty if every formula renders), for Claude's self-check.
  function latexErrors(text) {
    const errs = [];
    if (!text) return errs;
    const re = /\$\$([\s\S]+?)\$\$|(?<!\\)\$((?:\\\$|[^$])+?)\$/g;
    let m;
    while ((m = re.exec(text))) {
      const display = m[1] !== undefined;
      try {
        katex.renderToString(display ? m[1] : m[2], { displayMode: display, throwOnError: true });
      } catch (e) {
        errs.push(String(e?.message ?? e).replace(/^KaTeX parse error: /, "").slice(0, 160));
      }
    }
    if (text.replace(re, "").replace(/\\\$/g, "").includes("$")) errs.push("Unmatched $ (math left open)");
    return errs;
  }

  window.richTextToHtml = richTextToHtml;
  window.latexErrors = latexErrors;
})();
