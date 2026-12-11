(async () => {
  const B = window.hgBridge, st = document.getElementById("st"), go = document.getElementById("go");
  try { const c = (await B.config()).value || {}; document.getElementById("ver").textContent = c.server ? `Version ${c.version} · ${c.server}` : `Version ${c.version}`; } catch (e) {}
  if (location.hash === "#noconfig") {
    go.hidden = true; st.className = "st err";
    st.textContent = "This installation has no config.json (server address, tenant and client id). Ask IT to reinstall the app from the company server.";
    return;
  }
  go.onclick = async () => {
    go.disabled = true; st.className = "st"; st.textContent = "Your browser opens for the Microsoft sign-in. Come back here when it says you are signed in.";
    const r = await B.signIn();
    if (!r.ok) { go.disabled = false; st.className = "st err"; st.textContent = "Sign-in did not complete: " + (r.error.message || r.error.code) + ". Try again."; }
    else st.textContent = "Signed in – opening the BOQ Analyzer…";
  };
})();
