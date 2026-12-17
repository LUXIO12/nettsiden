window.NVAuth = (() => {
  const { state, showView, renderResults, normalizeResultSummary } = window.NVApp;
  const resultRows = document.getElementById("saved-results");
  let clientInitError = "";

  function isSecureSite() {
    return window.isSecureContext && /^https?:$/.test(window.location.protocol);
  }

  function setupMessage() {
    if (!window.supabase?.createClient) return "Innlogging og lagring er ikke tilgjengelig akkurat nå. Du kan fortsatt ta testen uten konto.";
    const config = window.NV_SUPABASE_CONFIG;
    if (!config?.url || !config?.anonKey) return "Innlogging, lagring og delingslenker er ikke aktivert i denne demoen ennå. Du kan fortsatt ta testen uten konto.";
    if (!isSecureSite()) return "Innlogging krever at siden åpnes fra HTTPS eller localhost. En file://-adresse støtter ikke Google-innlogging.";
    if (!state.supabase) return clientInitError || "Supabase-klienten er ikke klar ennå. Last siden på nytt, og kontroller nettverkstilkoblingen.";
    return "";
  }

  function renderAuthControls() {
    const button = document.getElementById("account-button");
    button.textContent = state.user ? "Min side" : setupMessage() ? "Innlogging kommer snart" : "Logg inn";
    button.dataset.action = state.user ? "open-account" : "auth-open";
    renderResultAuthState();
  }

  function renderResultAuthState() {
    const note = document.getElementById("result-auth-note");
    if (!note) return;
    note.textContent = state.user
      ? "Innlogget: lagrede resultater er private på kontoen din. Delingslenker viser bare en anonymisert oppsummering."
      : setupMessage()
        ? "Lagring og deling er ikke aktivert i denne demoen. Resultatet vises bare her i nettleseren."
        : "Logg inn for å lagre resultatet på kontoen din eller lage en privat delingslenke.";
    const saveButton = document.getElementById("save-result");
    if (saveButton && state.savedResultId) saveButton.textContent = "✓ Resultat lagret";
  }

  function updateAuthDialog() {
    const unavailable = setupMessage();
    const notice = document.getElementById("auth-setup-notice");
    const config = window.NV_SUPABASE_CONFIG;
    notice.textContent = unavailable
      ? config?.url && config?.anonKey
        ? `${unavailable} Aktiver Google i Supabase. I Google Cloud brukes ${config.url}/auth/v1/callback som autorisert redirect-URI. Legg nettstedets HTTPS-adresse til i Supabase sin redirect-allowlist. Google-klienthemmeligheten skal bare legges inn i Supabase.`
        : unavailable
      : "";
    notice.classList.toggle("hidden", !unavailable);
    document.getElementById("google-auth").disabled = Boolean(unavailable);
    document.getElementById("auth-submit").disabled = Boolean(unavailable);
    document.getElementById("auth-email").disabled = Boolean(unavailable);
    document.getElementById("auth-password").disabled = Boolean(unavailable);

    const signup = state.authMode === "signup";
    document.getElementById("auth-title").textContent = signup ? "Opprett konto" : "Logg inn";
    document.getElementById("auth-description").textContent = signup
      ? "Opprett konto med e-post og et eget passord."
      : "Lagre og del resultatene dine på en trygg måte.";
    document.getElementById("auth-submit").textContent = signup ? "Opprett konto" : "Logg inn";
    document.getElementById("auth-password").autocomplete = signup ? "new-password" : "current-password";
    document.getElementById("password-hint").textContent = signup
      ? "Bruk minst 8 tegn. Passordet håndteres av Supabase."
      : "Passordet håndteres av Supabase og lagres ikke av nettsiden.";
    document.getElementById("auth-mode-toggle").textContent = signup
      ? "Har du allerede konto? Logg inn"
      : "Har du ikke konto? Opprett konto";
  }

  function openAuthDialog(action) {
    state.pendingAction = setupMessage() ? null : action || null;
    document.getElementById("auth-message").textContent = "";
    updateAuthDialog();
    document.getElementById("auth-dialog").classList.remove("hidden");
    if (!setupMessage()) document.getElementById("auth-email").focus();
  }

  function closeAuthDialog(clearAction) {
    document.getElementById("auth-dialog").classList.add("hidden");
    document.getElementById("auth-password").value = "";
    if (clearAction) {
      state.pendingAction = null;
      clearPendingAuth();
    }
  }

  function requireAuthentication(action) {
    if (setupMessage()) {
      openAuthDialog(null);
      return false;
    }
    if (state.user) return true;
    openAuthDialog(action);
    return false;
  }

  function toDatabaseAreas(result) {
    return result.areas.map((area) => ({
      id: area.id,
      name: area.name,
      score: area.average
    }));
  }

  function persistPendingAuth() {
    if (!state.pendingAction) return true;
    try {
      sessionStorage.setItem("nv-pending-auth-action", state.pendingAction);
      if (state.currentResult) sessionStorage.setItem("nv-pending-result", JSON.stringify(state.currentResult));
      return true;
    } catch (error) {
      console.warn("Resultatsammendraget kunne ikke klargjøres for innlogging.", error);
      document.getElementById("auth-message").textContent = "Nettleseren blokkerte midlertidig lagring. Resultatet kan forsvinne under innloggingen.";
      clearPendingAuth();
      return false;
    }
  }

  function clearPendingAuth() {
    try {
      sessionStorage.removeItem("nv-pending-auth-action");
      sessionStorage.removeItem("nv-pending-result");
    } catch (error) {
      console.warn("Midlertidig innloggingsinformasjon kunne ikke fjernes fra nettleserøkten.", error);
    }
  }

  async function insertCurrentResult() {
    const { data, error } = await state.supabase
      .from("saved_results")
      .insert({
        user_id: state.user.id,
        tier: state.currentResult.tier,
        areas: toDatabaseAreas(state.currentResult)
      })
      .select("id")
      .single();
    if (error) throw error;
    state.savedResultId = data.id;
    document.getElementById("save-result").textContent = "✓ Resultat lagret";
    return data.id;
  }

  async function saveResult() {
    if (!state.currentResult) {
      document.getElementById("result-auth-note").textContent = "Fullfør testen før du lagrer et resultat.";
      return;
    }
    if (!requireAuthentication("save")) return;
    const button = document.getElementById("save-result");
    button.disabled = true;
    button.textContent = "Lagrer …";
    try {
      if (!state.savedResultId) await insertCurrentResult();
      document.getElementById("result-auth-note").textContent = "Resultatet er lagret på kontoen din. Fritekstsvarene ble ikke lagret.";
    } catch (error) {
      console.error("Resultatet kunne ikke lagres i Supabase.", error);
      document.getElementById("result-auth-note").textContent = `Resultatet kunne ikke lagres: ${error.message}`;
      button.textContent = "Prøv å lagre igjen";
    } finally {
      button.disabled = false;
    }
  }

  function randomToken() {
    const bytes = new Uint8Array(32);
    window.crypto.getRandomValues(bytes);
    return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function hashToken(token) {
    const digest = await window.crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  }

  async function insertShareLink(resultId) {
    const token = randomToken();
    const tokenHash = await hashToken(token);
    const { data, error } = await state.supabase
      .from("share_links")
      .insert({ user_id: state.user.id, result_id: resultId, token_hash: tokenHash })
      .select("id,expires_at")
      .single();
    if (error) throw error;
    return {
      id: data.id,
      resultId,
      url: `${window.location.origin}${window.location.pathname}#share=${token}`,
      expiresAt: data.expires_at
    };
  }

  async function shareCurrentResult() {
    if (!state.currentResult) {
      document.getElementById("result-auth-note").textContent = "Fullfør testen før du deler et resultat.";
      return;
    }
    if (!requireAuthentication("share")) return;
    const button = document.getElementById("share-result");
    button.disabled = true;
    button.textContent = "Lager lenke …";
    try {
      if (!state.savedResultId) await insertCurrentResult();
      const share = await insertShareLink(state.savedResultId);
      state.shareLinkId = share.id;
      state.shareUrl = share.url;
      document.getElementById("share-link").value = share.url;
      document.getElementById("share-result-panel").classList.remove("hidden");
      document.getElementById("result-auth-note").textContent = "Privat delingslenke opprettet. Den utløper automatisk etter 30 dager.";
      button.textContent = "Lag ny delingslenke";
    } catch (error) {
      console.error("Delingslenken kunne ikke opprettes.", error);
      document.getElementById("result-auth-note").textContent = `Delingslenken kunne ikke opprettes: ${error.message}`;
      button.textContent = "Prøv å dele igjen";
    } finally {
      button.disabled = false;
    }
  }

  async function copyShareLink() {
    const input = document.getElementById("share-link");
    try {
      await window.navigator.clipboard.writeText(input.value);
      document.getElementById("result-auth-note").textContent = "Delingslenken er kopiert.";
    } catch (error) {
      console.warn("Nettleseren tillot ikke automatisk kopiering av delingslenken.", error);
      input.focus();
      input.select();
      document.getElementById("result-auth-note").textContent = "Lenken er markert. Kopier den med Ctrl+C eller ⌘C.";
    }
  }

  async function revokeCurrentShare() {
    if (!state.shareLinkId || !state.supabase || !state.user) return;
    try {
      const { error } = await state.supabase
        .from("share_links")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", state.shareLinkId)
        .eq("user_id", state.user.id);
      if (error) throw error;
      state.shareLinkId = null;
      state.shareUrl = "";
      document.getElementById("share-result-panel").classList.add("hidden");
      document.getElementById("result-auth-note").textContent = "Delingslenken er trukket tilbake.";
    } catch (error) {
      console.error("Delingslenken kunne ikke trekkes tilbake.", error);
      document.getElementById("result-auth-note").textContent = `Delingslenken kunne ikke trekkes tilbake: ${error.message}`;
    }
  }

  function isValidId(value) {
    return typeof value === "string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(value);
  }

  function formatDate(value) {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? "ukjent dato" : date.toLocaleDateString("nb-NO");
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>"']/g, (character) => ({
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      "\"": "&quot;",
      "'": "&#39;"
    })[character]);
  }

  function renderSavedResults() {
    if (!state.savedResults.length) {
      resultRows.innerHTML = '<div class="saved-empty">Du har ikke lagret noen resultater ennå. Fullfør testen og velg «Lagre resultat».</div>';
      return;
    }
    resultRows.innerHTML = state.savedResults.map((row) => {
      if (!isValidId(row.id)) return "";
      const result = normalizeResultSummary(row);
      if (!result) return "";
      const areasText = result.areas.map((area) => `${area.name} (${area.average.toFixed(1).replace(".", ",")}/5)`).join(" · ");
      const shares = state.shareRecords.filter((share) => share.result_id === row.id);
      const generated = state.generatedLinks[row.id];
      return `<article class="saved-result-card">
        <div><span class="saved-tier">${result.tier === "premium" ? "Premium" : "Basic"}</span><h2>Resultat fra ${escapeHtml(formatDate(row.created_at))}</h2><p>${escapeHtml(areasText)}</p></div>
        <div class="saved-result-actions">
          <button class="button button-outline" data-action="open-saved" data-open-saved="${row.id}">Vis resultat</button>
          <button class="button button-primary" data-action="share-saved" data-share-saved="${row.id}">Lag delingslenke</button>
          <button class="button button-quiet" data-action="delete-saved" data-delete-saved="${row.id}">Slett</button>
        </div>
        ${shares.map((share) => {
          const expired = new Date(share.expires_at) <= new Date();
          const active = !share.revoked_at && !expired;
          const status = share.revoked_at ? "trukket tilbake" : expired ? "utløpt" : `aktiv til ${escapeHtml(formatDate(share.expires_at))}`;
          return `<div class="saved-share-state"><span>Delingslenke ${status}</span>${active ? `<button class="button button-quiet" data-action="revoke-saved" data-revoke-saved="${share.id}">Trekk tilbake</button>` : ""}</div>`;
        }).join("")}
        ${generated ? `<div class="account-generated-link"><label for="generated-${row.id}">Kopier den nye lenken</label><div class="share-link-row"><input id="generated-${row.id}" type="url" readonly value="${escapeHtml(generated.url)}"><button class="button button-outline" data-action="copy-saved" data-copy-saved="${row.id}">Kopier</button></div></div>` : ""}
      </article>`;
    }).join("");
  }

  async function loadAccount() {
    document.getElementById("account-email").textContent = state.user?.email || "";
    document.getElementById("account-error").textContent = "";
    resultRows.innerHTML = '<div class="saved-empty">Laster lagrede resultater …</div>';
    showView("account");
    try {
      const [resultsResponse, sharesResponse] = await Promise.all([
        state.supabase.from("saved_results").select("id,tier,areas,created_at").order("created_at", { ascending: false }),
        state.supabase.from("share_links").select("id,result_id,expires_at,revoked_at").order("created_at", { ascending: false })
      ]);
      if (resultsResponse.error) throw resultsResponse.error;
      if (sharesResponse.error) throw sharesResponse.error;
      state.savedResults = resultsResponse.data || [];
      state.shareRecords = sharesResponse.data || [];
      renderSavedResults();
    } catch (error) {
      console.error("Lagrede resultater kunne ikke lastes.", error);
      resultRows.innerHTML = "";
      document.getElementById("account-error").textContent = `Lagrede resultater kunne ikke lastes: ${error.message}`;
    }
  }

  async function shareSavedResult(resultId) {
    if (!isValidId(resultId) || !state.user) return;
    const row = state.savedResults.find((result) => result.id === resultId);
    if (!normalizeResultSummary(row)) return;
    try {
      const share = await insertShareLink(resultId);
      state.generatedLinks[resultId] = share;
      state.shareRecords.unshift({
        id: share.id,
        result_id: resultId,
        expires_at: share.expiresAt,
        revoked_at: null
      });
      renderSavedResults();
    } catch (error) {
      console.error("Delingslenken kunne ikke opprettes for det lagrede resultatet.", error);
      document.getElementById("account-error").textContent = `Delingslenken kunne ikke opprettes: ${error.message}`;
    }
  }

  async function copySavedShare(resultId) {
    const link = state.generatedLinks[resultId]?.url;
    const input = document.getElementById(`generated-${resultId}`);
    if (!link || !input) return;
    try {
      await window.navigator.clipboard.writeText(link);
      document.getElementById("account-error").textContent = "Delingslenken er kopiert.";
    } catch (error) {
      console.warn("Nettleseren tillot ikke automatisk kopiering av delingslenken.", error);
      input.focus();
      input.select();
      document.getElementById("account-error").textContent = "Lenken er markert. Kopier den med Ctrl+C eller ⌘C.";
    }
  }

  async function revokeSavedShare(shareId) {
    if (!isValidId(shareId) || !state.user) return;
    try {
      const { error } = await state.supabase
        .from("share_links")
        .update({ revoked_at: new Date().toISOString() })
        .eq("id", shareId)
        .eq("user_id", state.user.id);
      if (error) throw error;
      state.generatedLinks = {};
      await loadAccount();
    } catch (error) {
      console.error("Delingslenken kunne ikke trekkes tilbake.", error);
      document.getElementById("account-error").textContent = `Delingslenken kunne ikke trekkes tilbake: ${error.message}`;
    }
  }

  async function deleteSavedResult(resultId) {
    if (!isValidId(resultId) || !window.confirm("Vil du slette dette resultatet og tilhørende delingslenker?")) return;
    try {
      const { error } = await state.supabase
        .from("saved_results")
        .delete()
        .eq("id", resultId)
        .eq("user_id", state.user.id);
      if (error) throw error;
      state.generatedLinks = {};
      await loadAccount();
    } catch (error) {
      console.error("Resultatet kunne ikke slettes.", error);
      document.getElementById("account-error").textContent = `Resultatet kunne ikke slettes: ${error.message}`;
    }
  }

  function renderSharedResult(payload) {
    const result = normalizeResultSummary({
      tier: payload.tier,
      created_at: payload.created_at,
      areas: payload.areas
    });
    const status = document.getElementById("shared-status");
    const container = document.getElementById("shared-areas");
    if (!result) {
      status.textContent = "Denne lenken er ugyldig eller viser ikke lenger et resultat.";
      container.innerHTML = "";
      return;
    }
    status.textContent = `Delt ${formatDate(result.createdAt)} · anonymisert`;
    container.innerHTML = result.areas.map((area, index) => `
      <article class="area-result-card">
        <span class="area-rank">${String(index + 1).padStart(2, "0")}</span>
        <div class="area-result-copy"><span class="area-result-label">Fagområde</span><h3>${area.name}</h3><p>Personlig interesseskår fra testen.</p></div>
        <div class="area-score"><strong>${area.average.toFixed(1).replace(".", ",")}</strong><span>av 5</span></div>
      </article>`).join("");
  }

  async function loadSharedResult(token) {
    showView("shared");
    const status = document.getElementById("shared-status");
    document.getElementById("shared-areas").innerHTML = "";
    if (!/^[a-f0-9]{64}$/i.test(token)) {
      status.textContent = "Delingslenken er ugyldig.";
      return;
    }
    if (!state.supabase || !isSecureSite()) {
      status.textContent = "Delingslenken krever et konfigurert Supabase-prosjekt og en HTTPS- eller localhost-adresse.";
      return;
    }
    try {
      const { data, error } = await state.supabase.rpc("get_shared_result", { p_token: token });
      if (error) throw error;
      const result = Array.isArray(data) ? data[0] : data;
      if (!result) {
        status.textContent = "Lenken er utløpt, trukket tilbake eller finnes ikke.";
        return;
      }
      renderSharedResult(result);
    } catch (error) {
      console.error("Det delte resultatet kunne ikke lastes.", error);
      status.textContent = `Det delte resultatet kunne ikke lastes: ${error.message}`;
    }
  }

  async function completePendingAction() {
    if (!state.user || !state.pendingAction) return;
    const action = state.pendingAction;
    state.pendingAction = null;
    clearPendingAuth();
    closeAuthDialog(false);
    if (action === "save") await saveResult();
    if (action === "share") await shareCurrentResult();
  }

  async function handleAuthSubmit(event) {
    event.preventDefault();
    const message = document.getElementById("auth-message");
    if (!state.supabase || setupMessage()) {
      updateAuthDialog();
      return;
    }
    const email = document.getElementById("auth-email").value.trim();
    const password = document.getElementById("auth-password").value;
    const button = document.getElementById("auth-submit");
    button.disabled = true;
    message.textContent = state.authMode === "signup" ? "Oppretter konto …" : "Logger inn …";
    if (!persistPendingAuth()) return;
    try {
      const response = state.authMode === "signup"
        ? await state.supabase.auth.signUp({
          email,
          password,
          options: { emailRedirectTo: `${window.location.origin}${window.location.pathname}` }
        })
        : await state.supabase.auth.signInWithPassword({ email, password });
      if (response.error) throw response.error;
      if (state.authMode === "signup" && !response.data.session) {
        message.textContent = "Kontoen er opprettet. Bekreft e-postadressen via lenken du får, og logg deretter inn.";
        return;
      }
      message.textContent = "Innloggingen er godkjent.";
      if (response.data.session) {
        state.user = response.data.session.user;
        renderAuthControls();
        await completePendingAction();
        if (!state.pendingAction) closeAuthDialog(false);
      }
    } catch (error) {
      console.error("Innloggingen kunne ikke fullføres.", error);
      message.textContent = `Innloggingen kunne ikke fullføres: ${error.message}`;
    } finally {
      button.disabled = Boolean(setupMessage());
    }
  }

  async function signInWithGoogle() {
    const message = document.getElementById("auth-message");
    if (!state.supabase || setupMessage()) {
      updateAuthDialog();
      return;
    }
    if (!persistPendingAuth()) return;
    message.textContent = "Åpner Google-innlogging …";
    try {
      const { error } = await state.supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}${window.location.pathname}` }
      });
      if (error) throw error;
    } catch (error) {
      console.error("Google-innloggingen kunne ikke startes.", error);
      message.textContent = `Google-innloggingen kunne ikke startes: ${error.message}`;
    }
  }

  async function signOut() {
    if (!state.supabase) return;
    try {
      const { error } = await state.supabase.auth.signOut();
      if (error) throw error;
      state.user = null;
      state.savedResultId = null;
      state.shareLinkId = null;
      renderAuthControls();
      showView("home");
    } catch (error) {
      console.error("Du kunne ikke logges ut.", error);
      document.getElementById("account-error").textContent = `Du kunne ikke logges ut: ${error.message}`;
    }
  }

  function restorePendingResult() {
    try {
      const action = sessionStorage.getItem("nv-pending-auth-action");
      const data = sessionStorage.getItem("nv-pending-result");
      if (action === "save" || action === "share") state.pendingAction = action;
      if (!data) return;
      const result = normalizeResultSummary(JSON.parse(data));
      if (!result) return;
      state.currentResult = result;
      state.tier = result.tier;
      renderResults(result);
      showView("results");
    } catch (error) {
      console.warn("Resultatsammendraget kunne ikke gjenopprettes etter innlogging.", error);
    }
  }

  async function initialize() {
    const config = window.NV_SUPABASE_CONFIG;
    if (window.supabase?.createClient && config?.url && config?.anonKey) {
      try {
        state.supabase = window.supabase.createClient(config.url, config.anonKey, {
          auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
        });
      } catch (error) {
        clientInitError = `Supabase-klienten kunne ikke startes: ${error.message}`;
        console.error("Supabase-klienten kunne ikke startes.", error);
      }
    }

    restorePendingResult();
    renderAuthControls();
    const shareToken = new URLSearchParams(window.location.hash.slice(1)).get("share");
    if (!state.supabase) {
      if (shareToken) await loadSharedResult(shareToken);
      return;
    }

    try {
      const { data, error } = await state.supabase.auth.getSession();
      if (error) throw error;
      state.user = data.session?.user || null;
      renderAuthControls();
      state.supabase.auth.onAuthStateChange((_event, session) => {
        state.user = session?.user || null;
        renderAuthControls();
        if (state.user && state.pendingAction) window.setTimeout(completePendingAction, 0);
      });
      if (state.user && state.pendingAction) await completePendingAction();
    } catch (error) {
      console.error("Supabase-innloggingstilstanden kunne ikke leses.", error);
    }
    if (shareToken) await loadSharedResult(shareToken);
  }

  document.getElementById("auth-form").addEventListener("submit", handleAuthSubmit);
  document.addEventListener("click", (event) => {
    const actionElement = event.target.closest("[data-action]");
    const action = actionElement?.dataset.action;
    if (action === "auth-open") openAuthDialog(null);
    if (action === "auth-close") closeAuthDialog(true);
    if (action === "toggle-auth-mode") {
      state.authMode = state.authMode === "login" ? "signup" : "login";
      document.getElementById("auth-message").textContent = "";
      updateAuthDialog();
    }
    if (action === "google-auth") signInWithGoogle();
    if (action === "open-account" && state.user) loadAccount();
    if (action === "account-home") showView("home");
    if (action === "sign-out") signOut();
    if (action === "copy-share") copyShareLink();
    if (action === "revoke-share") revokeCurrentShare();
    if (action === "share-saved") {
      const id = event.target.closest("[data-share-saved]")?.dataset.shareSaved;
      if (isValidId(id)) shareSavedResult(id);
    }
    if (action === "copy-saved") {
      const id = event.target.closest("[data-copy-saved]")?.dataset.copySaved;
      if (isValidId(id)) copySavedShare(id);
    }
    if (action === "revoke-saved") {
      const id = event.target.closest("[data-revoke-saved]")?.dataset.revokeSaved;
      if (isValidId(id)) revokeSavedShare(id);
    }
    if (action === "delete-saved") {
      const id = event.target.closest("[data-delete-saved]")?.dataset.deleteSaved;
      if (isValidId(id)) deleteSavedResult(id);
    }
    if (action === "open-saved") {
      const id = event.target.closest("[data-open-saved]")?.dataset.openSaved;
      const row = state.savedResults.find((result) => result.id === id);
      const summary = normalizeResultSummary(row);
      if (summary) {
        state.savedResultId = row.id;
        state.shareLinkId = null;
        state.shareUrl = "";
        renderResults(summary);
        showView("results");
      }
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !document.getElementById("auth-dialog").classList.contains("hidden")) closeAuthDialog(true);
  });
  window.addEventListener("hashchange", () => {
    const token = new URLSearchParams(window.location.hash.slice(1)).get("share");
    if (token) loadSharedResult(token);
    else if (state.view === "shared") showView("home");
  });

  window.setTimeout(initialize, 0);

  return { renderResultAuthState, saveResult, shareCurrentResult };
})();
