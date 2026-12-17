(() => {
  'use strict';
  if (window.__qotCustomerAccountsReady) return;
  window.__qotCustomerAccountsReady = true;

  const SUPABASE_URL = 'https://iyelnragqgriycdyqowq.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_d-xqUkbQSgzZys3OfXzbiw_iyHzHItE';
  if (!window.supabase?.createClient) {
    console.error('[Qué Onda Travel] Supabase Auth no está disponible.');
    return;
  }

  const client = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
  });
  let session = null;
  let pendingBookingFormId = null;

  const style = document.createElement('style');
  style.textContent = `
    #qot-account-trigger{border:1px solid #d8bd7b;border-radius:999px;padding:10px 16px;background:#fffaf0;color:#075b50;font-weight:800;cursor:pointer;white-space:nowrap}
    #qot-account-trigger:hover{background:#fce8ef;border-color:#d94b86;color:#a92f67}
    #qot-account-overlay{position:fixed;inset:0;z-index:1000000;display:none;align-items:center;justify-content:center;padding:16px;background:rgba(4,30,28,.62);backdrop-filter:blur(8px)}
    #qot-account-overlay.qot-open{display:flex}
    #qot-account-panel{position:relative;width:min(100%,520px);max-height:min(88vh,780px);overflow:auto;border:1px solid #decda9;border-radius:26px;background:#fffaf1;color:#183f39;box-shadow:0 24px 80px #001c1b55;padding:25px}
    #qot-account-panel *{box-sizing:border-box}
    #qot-account-panel h2{margin:0 36px 8px 0;font:700 29px/1.1 Georgia,serif;color:#075b50}
    #qot-account-panel p{color:#63736d;line-height:1.5}
    #qot-account-panel label{display:block;margin:13px 0 6px;font-size:12px;font-weight:800;color:#315c53}
    #qot-account-panel input{display:block;width:100%;min-height:46px;border:1px solid #d8d2c3;border-radius:13px;background:white;padding:11px 13px;color:#183f39}
    #qot-account-panel input:focus{outline:2px solid #32aab0;border-color:#32aab0}
    #qot-account-panel button{font:inherit}
    #qot-account-panel .qot-account-primary{width:100%;margin-top:17px;border:0;border-radius:999px;padding:14px 18px;background:linear-gradient(110deg,#087b68,#145b50);color:white;font-weight:800;cursor:pointer}
    #qot-account-panel .qot-account-secondary{border:1px solid #d8bd7b;border-radius:999px;padding:10px 14px;background:#fff;color:#176653;font-weight:700;cursor:pointer}
    #qot-account-panel .qot-account-close{position:absolute;right:17px;top:15px;border:0;background:transparent;color:#547068;font-size:26px;cursor:pointer}
    #qot-account-panel .qot-account-tabs{display:flex;gap:8px;margin:18px 0}
    #qot-account-panel .qot-account-tabs button{flex:1}
    #qot-account-panel .qot-account-status{min-height:22px;margin:12px 0 0;color:#a92f67;font-size:13px}
    #qot-account-panel .qot-booking-card{margin:12px 0;padding:14px;border:1px solid #e4d9c4;border-radius:16px;background:#fff}
    #qot-account-panel .qot-booking-card strong{display:block;color:#075b50}
    #qot-account-panel .qot-booking-meta{margin-top:7px;color:#68756f;font-size:13px;line-height:1.5}
    #qot-account-panel .qot-account-empty{padding:18px;border-radius:15px;background:#f4f1e8;color:#64736d;text-align:center}
    @media(max-width:620px){#qot-account-panel{padding:21px;border-radius:22px}#qot-account-panel h2{font-size:25px}}
  `;
  document.head.appendChild(style);

  const overlay = document.createElement('div');
  overlay.id = 'qot-account-overlay';
  overlay.innerHTML = `
    <section id="qot-account-panel" role="dialog" aria-modal="true" aria-labelledby="qot-account-title">
      <button class="qot-account-close" type="button" aria-label="Cerrar">×</button>
      <div id="qot-account-content"></div>
    </section>`;
  document.body.appendChild(overlay);
  const content = overlay.querySelector('#qot-account-content');
  const closeButton = overlay.querySelector('.qot-account-close');

  function openPanel() { overlay.classList.add('qot-open'); }
  function closePanel() { overlay.classList.remove('qot-open'); }
  closeButton.addEventListener('click', closePanel);
  overlay.addEventListener('click', event => { if (event.target === overlay) closePanel(); });
  document.addEventListener('keydown', event => { if (event.key === 'Escape') closePanel(); });

  const trigger = document.createElement('button');
  trigger.id = 'qot-account-trigger';
  trigger.type = 'button';
  trigger.textContent = 'Mi cuenta';
  trigger.addEventListener('click', () => { openPanel(); renderAccount(); });
  const header = document.querySelector('header');
  const nav = header?.querySelector('nav');
  if (nav) nav.appendChild(trigger);
  else if (header) header.appendChild(trigger);

  function setStatus(message) {
    const node = content.querySelector('.qot-account-status');
    if (node) node.textContent = message || '';
  }

  function renderAuth(mode = 'login', notice = '') {
    const isRegister = mode === 'register';
    content.innerHTML = `
      <span style="color:#c43c7b;font-size:10px;font-weight:900;letter-spacing:2px">QUÉ ONDA TRAVEL · CLIENTES</span>
      <h2 id="qot-account-title">${isRegister ? 'Crea tu cuenta' : 'Bienvenido de vuelta'}</h2>
      <p>${isRegister ? 'Primero crea tu perfil; después podrás reservar y consultar tus viajes.' : 'Inicia sesión para administrar tu perfil y tus reservaciones.'}</p>
      <form id="qot-account-auth-form">
        ${isRegister ? '<label for="qot-account-name">Nombre completo</label><input id="qot-account-name" name="name" autocomplete="name" minlength="2" maxlength="100" required><label for="qot-account-phone">Teléfono</label><input id="qot-account-phone" name="phone" type="tel" autocomplete="tel" maxlength="30" required>' : ''}
        <label for="qot-account-email">Correo electrónico</label>
        <input id="qot-account-email" name="email" type="email" autocomplete="email" maxlength="254" required>
        <label for="qot-account-password">Contraseña</label>
        <input id="qot-account-password" name="password" type="password" autocomplete="${isRegister ? 'new-password' : 'current-password'}" minlength="8" required>
        <button class="qot-account-primary" type="submit">${isRegister ? 'Crear mi cuenta' : 'Iniciar sesión'}</button>
      </form>
      <div class="qot-account-status" role="status" aria-live="polite">${notice}</div>
      <div class="qot-account-tabs">
        <button class="qot-account-secondary" id="qot-account-switch" type="button">${isRegister ? 'Ya tengo cuenta' : 'Crear cuenta'}</button>
        ${isRegister ? '' : '<button class="qot-account-secondary" id="qot-account-reset" type="button">Olvidé mi contraseña</button>'}
      </div>`;
    content.querySelector('#qot-account-switch').addEventListener('click', () => renderAuth(isRegister ? 'login' : 'register'));
    content.querySelector('#qot-account-reset')?.addEventListener('click', resetPassword);
    content.querySelector('#qot-account-auth-form').addEventListener('submit', async event => {
      event.preventDefault();
      const form = new FormData(event.currentTarget);
      const email = String(form.get('email')).trim().toLowerCase();
      const password = String(form.get('password'));
      const submit = event.currentTarget.querySelector('button[type="submit"]');
      submit.disabled = true;
      submit.textContent = 'Procesando…';
      setStatus('');
      try {
        if (isRegister) {
          const fullName = String(form.get('name')).trim();
          const phone = String(form.get('phone')).trim();
          const result = await client.auth.signUp({
            email, password,
            options: {
              data: { full_name: fullName, phone },
              emailRedirectTo: window.location.origin + window.location.pathname
            }
          });
          if (result.error) throw result.error;
          if (!result.data.session) {
            renderAuth('login', 'Te enviamos un correo para confirmar tu cuenta. Confírmalo y después inicia sesión.');
            return;
          }
          session = result.data.session;
          await saveProfile(fullName, phone);
          await afterLogin();
        } else {
          const result = await client.auth.signInWithPassword({ email, password });
          if (result.error) throw result.error;
          session = result.data.session;
          await afterLogin();
        }
      } catch (error) {
        setStatus(error.message || 'No se pudo completar el acceso. Verifica tus datos e inténtalo de nuevo.');
      } finally {
        const button = content.querySelector('#qot-account-auth-form button[type="submit"]');
        if (button) { button.disabled = false; button.textContent = isRegister ? 'Crear mi cuenta' : 'Iniciar sesión'; }
      }
    });
  }

  async function resetPassword() {
    const email = content.querySelector('[name="email"]')?.value.trim();
    if (!email) { setStatus('Escribe tu correo electrónico primero.'); return; }
    const { error } = await client.auth.resetPasswordForEmail(email, {
      redirectTo: window.location.origin + window.location.pathname
    });
    setStatus(error ? error.message : 'Si el correo está registrado, recibirás instrucciones para restablecer tu contraseña.');
  }

  async function saveProfile(fullName, phone) {
    const user = session?.user;
    if (!user) return;
    const { error } = await client.from('customer_profiles').upsert({
      user_id: user.id,
      full_name: fullName,
      phone,
      updated_at: new Date().toISOString()
    }, { onConflict: 'user_id' });
    if (error) throw error;
    await client.auth.updateUser({ data: { full_name: fullName, phone } });
  }

  async function loadProfile() {
    const user = session?.user;
    if (!user) return null;
    const { data, error } = await client.from('customer_profiles')
      .select('full_name, phone')
      .eq('user_id', user.id)
      .maybeSingle();
    if (error) throw error;
    return data || {
      full_name: user.user_metadata?.full_name || '',
      phone: user.user_metadata?.phone || ''
    };
  }

  async function loadBookings() {
    const email = session?.user?.email;
    if (!email) return [];
    const { data, error } = await client.from('booking_requests')
      .select('id, service, trip_type, vehicle, pickup, destination, travel_date, travel_time, passengers, estimated_total_mxn, status, payment_status, payment_method, created_at')
      .ilike('customer_email', email)
      .order('created_at', { ascending: false })
      .limit(30);
    if (error) throw error;
    return data || [];
  }

  function renderBookings(bookings) {
    if (!bookings.length) return '<div class="qot-account-empty">Todavía no tienes reservaciones asociadas a esta cuenta.</div>';
    return bookings.map(booking => {
      const date = booking.travel_date ? new Date(booking.travel_date + 'T12:00:00').toLocaleDateString('es-MX') : 'Fecha por confirmar';
      const amount = Number(booking.estimated_total_mxn || 0).toLocaleString('es-MX', { style: 'currency', currency: 'MXN' });
      const safe = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
      return `<article class="qot-booking-card"><strong>${safe(booking.status || 'Pendiente')} · ${safe(date)}</strong><div class="qot-booking-meta">${safe(booking.pickup)} → ${safe(booking.destination)}<br>${safe(booking.vehicle)} · ${safe(booking.trip_type)} · ${safe(booking.passengers)} pasajero(s)<br>${amount} · Pago: ${safe(booking.payment_status || 'Pendiente')}</div></article>`;
    }).join('');
  }

  async function renderAccount() {
    if (!session) { renderAuth('login'); return; }
    content.innerHTML = '<span style="color:#c43c7b;font-size:10px;font-weight:900;letter-spacing:2px">MI ESPACIO · QUÉ ONDA TRAVEL</span><h2 id="qot-account-title">Tu cuenta</h2><p>Cargando tu perfil y tus viajes…</p>';
    try {
      const [profile, bookings] = await Promise.all([loadProfile(), loadBookings()]);
      content.innerHTML = `
        <span style="color:#c43c7b;font-size:10px;font-weight:900;letter-spacing:2px">MI ESPACIO · QUÉ ONDA TRAVEL</span>
        <h2 id="qot-account-title">Hola, ${String(profile.full_name || session.user.email).replace(/[&<>"']/g, '')}</h2>
        <div class="qot-account-tabs"><button class="qot-account-secondary" id="qot-account-profile-tab" type="button">Mi perfil</button><button class="qot-account-secondary" id="qot-account-trips-tab" type="button">Mis viajes</button></div>
        <section id="qot-account-profile-view">
          <form id="qot-account-profile-form">
            <label for="qot-profile-name">Nombre completo</label><input id="qot-profile-name" name="name" value="${String(profile.full_name || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;')}" minlength="2" maxlength="100" required>
            <label for="qot-profile-phone">Teléfono</label><input id="qot-profile-phone" name="phone" type="tel" value="${String(profile.phone || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;')}" maxlength="30" required>
            <label>Correo de la cuenta</label><input value="${String(session.user.email || '').replace(/&/g,'&amp;').replace(/"/g,'&quot;')}" disabled>
            <button class="qot-account-primary" type="submit">Guardar perfil</button>
          </form>
        </section>
        <section id="qot-account-trips-view" hidden><h3>Mis reservaciones</h3>${renderBookings(bookings)}</section>
        <div class="qot-account-status" role="status" aria-live="polite"></div>
        <button class="qot-account-secondary" id="qot-account-signout" type="button">Cerrar sesión</button>`;
      content.querySelector('#qot-account-profile-tab').addEventListener('click', () => {
        content.querySelector('#qot-account-profile-view').hidden = false;
        content.querySelector('#qot-account-trips-view').hidden = true;
      });
      content.querySelector('#qot-account-trips-tab').addEventListener('click', () => {
        content.querySelector('#qot-account-profile-view').hidden = true;
        content.querySelector('#qot-account-trips-view').hidden = false;
      });
      content.querySelector('#qot-account-profile-form').addEventListener('submit', async event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        try {
          await saveProfile(String(data.get('name')).trim(), String(data.get('phone')).trim());
          setStatus('Tu perfil se actualizó correctamente.');
          fillBookingFields();
        } catch (error) { setStatus(error.message || 'No pudimos guardar tu perfil.'); }
      });
      content.querySelector('#qot-account-signout').addEventListener('click', async () => {
        await client.auth.signOut();
        session = null;
        trigger.textContent = 'Mi cuenta';
        renderAuth('login', 'Cerraste sesión correctamente.');
      });
    } catch (error) {
      content.innerHTML = '<h2 id="qot-account-title">Tu cuenta</h2><p>No pudimos cargar tus datos. Inténtalo de nuevo más tarde.</p><div class="qot-account-status"></div>';
      setStatus(error.message || 'Error al cargar tu cuenta.');
    }
  }

  async function afterLogin() {
    trigger.textContent = 'Mi perfil';
    fillBookingFields();
    await renderAccount();
    if (pendingBookingFormId) {
      const targetForm = document.getElementById(pendingBookingFormId);
      pendingBookingFormId = null;
      closePanel();
      if (targetForm) targetForm.requestSubmit();
    }
  }

  async function fillBookingFields() {
    if (!session) return;
    const name = session.user.user_metadata?.full_name || '';
    const phone = session.user.user_metadata?.phone || '';
    const email = session.user.email || '';
    ['bookingForm', 'reservationForm'].forEach(formId => {
      const form = document.getElementById(formId);
      if (!form) return;
      const setIfEmpty = (selector, value) => {
        const input = form.querySelector(selector);
        if (input && !input.value && value) input.value = value;
      };
      setIfEmpty('[name="customerName"]', name);
      setIfEmpty('[name="customerPhone"]', phone);
      const emailInput = form.querySelector('[name="customerEmail"]');
      if (emailInput) { emailInput.value = email; emailInput.readOnly = true; }
    });
  }

  function installBookingGate() {
    ['bookingForm', 'reservationForm'].forEach(formId => {
      const form = document.getElementById(formId);
      if (!form || form.dataset.qotAccountGate === 'true') return;
      form.dataset.qotAccountGate = 'true';
      form.addEventListener('submit', event => {
        if (session?.user) return;
        event.preventDefault();
        event.stopImmediatePropagation();
        pendingBookingFormId = formId;
        openPanel();
        renderAuth('login', 'Para reservar, primero inicia sesión o crea tu cuenta.');
      }, true);
    });
  }

  client.auth.getSession().then(({ data }) => {
    session = data.session;
    if (session) { trigger.textContent = 'Mi perfil'; fillBookingFields(); }
    installBookingGate();
  });
  client.auth.onAuthStateChange((_event, nextSession) => {
    session = nextSession;
    trigger.textContent = session ? 'Mi perfil' : 'Mi cuenta';
    if (session) fillBookingFields();
  });
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', installBookingGate, { once: true });
  } else installBookingGate();
})();