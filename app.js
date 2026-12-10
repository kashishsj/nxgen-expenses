/* NXGen Expenses: browser client. The anon key is intended for public clients;
   data access is enforced by the Supabase RLS policies in schema.sql. */
const SUPABASE_URL = window.NXGEN_CONFIG?.supabaseUrl || '';
const SUPABASE_ANON_KEY = window.NXGEN_CONFIG?.supabaseAnonKey || '';
const CURRENCY = 'INR';
const EXPENSE_CATEGORIES = ['Food', 'Travel', 'Others'];
const EARNING_CATEGORIES = ['Salary', 'Reimbursement', 'Other Earnings'];

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];
const authView = $('#auth-view');
const appView = $('#app-view');
let supabase = null;
let currentUser = null;
let currentProfile = null;
let allTransactions = [];
let allProfiles = [];
let authMode = 'login';
let transactionType = 'expense';
let toastTimer;

function money(amount) {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: CURRENCY, maximumFractionDigits: 2 }).format(Number(amount || 0));
}
function safeText(value = '') {
  return String(value).replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[char]));
}
function friendlyDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(`${value}T12:00:00`));
}
function initials(name = 'NX') { return name.trim().split(/\s+/).slice(0, 2).map((part) => part[0]).join('').toUpperCase(); }
function showToast(message, error = false) {
  const toast = $('#toast'); toast.textContent = message; toast.classList.toggle('error', error); toast.classList.remove('hidden');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.add('hidden'), 3500);
}
function showNotice(element, message, kind = 'error') {
  element.textContent = message; element.className = `notice ${kind}`;
}
function friendlyError(error) {
  const message = error?.message || 'Something went wrong. Please try again.';
  if (/Invalid login credentials/i.test(message)) return 'That email and password do not match.';
  if (/User already registered/i.test(message)) return 'An account with that email already exists. Try signing in.';
  if (/Email not confirmed/i.test(message)) return 'Please confirm your email before signing in. Check your inbox.';
  return message;
}

function setAuthMode(mode) {
  authMode = mode;
  const register = mode === 'register';
  $('#auth-eyebrow').textContent = register ? 'JOIN YOUR WORKSPACE' : 'WELCOME BACK';
  $('#auth-title').textContent = register ? 'Create your account' : 'Sign in to your workspace';
  $('#auth-subtitle').textContent = register ? 'Set up your personal financial workspace.' : 'Your team’s financial picture, right where you left it.';
  $('#name-wrap').classList.toggle('hidden', !register);
  $('#full-name').required = register;
  $('#password').autocomplete = register ? 'new-password' : 'current-password';
  $('#auth-submit').innerHTML = register ? 'Create account <span>→</span>' : 'Sign in <span>→</span>';
  $('#switch-prompt').textContent = register ? 'Already have an account?' : 'New to NXGen?';
  $('#auth-switch').textContent = register ? 'Sign in' : 'Create an account';
  $('#auth-message').classList.add('hidden');
}

async function onAuthSubmit(event) {
  event.preventDefault();
  const button = $('#auth-submit');
  const email = $('#email').value.trim();
  const password = $('#password').value;
  button.disabled = true; button.textContent = authMode === 'register' ? 'Creating account…' : 'Signing in…';
  try {
    if (authMode === 'register') {
      const fullName = $('#full-name').value.trim();
      if (fullName.length < 2) throw new Error('Enter your full name (at least 2 characters).');
      const { data, error } = await supabase.auth.signUp({ email, password, options: { data: { full_name: fullName } } });
      if (error) throw error;
      if (data.session) await loadWorkspace(data.user);
      else showNotice($('#auth-message'), 'Account created. Check your email to confirm your address, then sign in.', 'success');
    } else {
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      await loadWorkspace(data.user);
    }
  } catch (error) { showNotice($('#auth-message'), friendlyError(error)); }
  finally { button.disabled = false; button.innerHTML = authMode === 'register' ? 'Create account <span>→</span>' : 'Sign in <span>→</span>'; }
}

async function loadWorkspace(user) {
  if (!user || currentUser?.id === user.id) return;
  currentUser = user;
  authView.classList.add('hidden'); appView.classList.remove('hidden');
  $('#today-label').textContent = new Intl.DateTimeFormat('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }).format(new Date());
  $('#year').textContent = new Date().getFullYear();
  try {
    const { data: profile, error: profileError } = await supabase.from('profiles').select('id, full_name, email, role, created_at').eq('id', user.id).single();
    if (profileError) throw profileError;
    currentProfile = profile;
    const isAdmin = profile.role === 'admin';
    const name = profile.full_name || user.email.split('@')[0];
    $('#side-name').textContent = name; $('#side-role').textContent = isAdmin ? 'Administrator' : 'Team member';
    $('#side-avatar').textContent = initials(name); $('#header-avatar').textContent = initials(name); $('#header-name').textContent = name;
    $$('.admin-only').forEach((node) => node.classList.toggle('hidden', !isAdmin));
    $('#welcome-title').textContent = `${greeting()}, ${name.split(' ')[0]}`;
    $('#welcome-kicker').textContent = isAdmin ? 'TEAM FINANCIAL SNAPSHOT' : 'YOUR FINANCIAL SNAPSHOT';
    $('#welcome-copy').textContent = isAdmin ? 'Here’s the latest financial picture across your team.' : 'Here’s what’s happening with your finances.';
    $('#recent-heading').textContent = isAdmin ? 'Latest team transactions' : 'Recent transactions';
    if (isAdmin) {
      const { data: profiles, error } = await supabase.from('profiles').select('id, full_name, email, role, created_at').order('full_name');
      if (error) throw error; allProfiles = profiles || [];
      const { data: rows, error: txError } = await supabase.from('transactions').select('id,user_id,transaction_type,category,amount,description,transaction_date,created_at,updated_at,profiles(full_name)');
      if (txError) throw txError; allTransactions = rows || [];
    } else {
      const { data: rows, error } = await supabase.from('transactions').select('id,user_id,transaction_type,category,amount,description,transaction_date,created_at,updated_at').eq('user_id', user.id);
      if (error) throw error; allTransactions = rows || [];
      allProfiles = [profile];
    }
    allTransactions.sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.created_at.localeCompare(a.created_at));
    renderAll();
  } catch (error) {
    console.error(error);
    currentUser = null; currentProfile = null; allTransactions = []; allProfiles = [];
    appView.classList.add('hidden'); authView.classList.remove('hidden');
    const detail = /row-level security|permission|not allowed/i.test(error.message || '')
      ? 'Your account could not access its profile. Check that schema.sql was applied and the profile exists.'
      : `Signed in, but the workspace could not load: ${friendlyError(error)}`;
    showNotice($('#auth-message'), detail);
  }
}
function greeting() { const hour = new Date().getHours(); return hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening'; }

function renderAll() {
  renderMetrics(); renderChart(); renderBreakdown(); renderRecent(); renderTransactions();
  if (currentProfile?.role === 'admin') renderMembers();
  populateCategoryFilter();
}
function totals(rows) {
  return rows.reduce((result, row) => { result[row.transaction_type] += Number(row.amount); result.count += 1; return result; }, { expense: 0, earning: 0, count: 0 });
}
function renderMetrics() {
  const summary = totals(allTransactions);
  const isAdmin = currentProfile?.role === 'admin';
  const members = allProfiles.filter((profile) => profile.role === 'member').length;
  const cards = isAdmin ? [
    ['Team expenses', money(summary.expense), 'Across all team members', '↘', ''],
    ['Team earnings', money(summary.earning), 'All recorded earnings', '↗', ''],
    ['Team balance', money(summary.earning - summary.expense), 'Earnings less expenses', '⌁', 'balance-card'],
    ['Registered members', members, 'People in your workspace', '♧', '']
  ] : [
    ['Total expenses', money(summary.expense), `${allTransactions.filter((item) => item.transaction_type === 'expense').length} expense entries`, '↘', ''],
    ['Remaining balance', money(summary.earning - summary.expense), 'Earnings less expenses', '⌁', 'balance-card'],
    ['Transactions', summary.count, 'Expenses and earnings', '↕', ''],
    ['This month', money(totals(allTransactions.filter((item) => item.transaction_type === 'expense' && item.transaction_date.slice(0, 7) === new Date().toISOString().slice(0, 7))).expense), 'Expenses recorded this month', '◷', '']
  ];
  $('#metrics').innerHTML = cards.map(([label, value, foot, icon, klass]) => `<article class="metric-card ${klass}"><div class="metric-top"><span class="metric-label">${label}</span><span class="metric-icon">${icon}</span></div><div class="metric-value">${value}</div><div class="metric-foot">${foot}</div></article>`).join('');
  $('#member-count').innerHTML = `<article class="metric-card"><div class="metric-top"><span class="metric-label">Team members</span><span class="metric-icon">♧</span></div><div class="metric-value">${members}</div><div class="metric-foot">Registered workspace accounts</div></article><article class="metric-card"><div class="metric-top"><span class="metric-label">Team transactions</span><span class="metric-icon">↕</span></div><div class="metric-value">${summary.count}</div><div class="metric-foot">All recorded team activity</div></article><article class="metric-card"><div class="metric-top"><span class="metric-label">This month’s expenses</span><span class="metric-icon">◷</span></div><div class="metric-value">${money(totals(allTransactions.filter((item) => item.transaction_type === 'expense' && item.transaction_date.slice(0, 7) === new Date().toISOString().slice(0, 7))).expense)}</div><div class="metric-foot">Across your workspace</div></article><article class="metric-card"><div class="metric-top"><span class="metric-label">Total activity</span><span class="metric-icon">⌁</span></div><div class="metric-value">${money(summary.expense + summary.earning)}</div><div class="metric-foot">Expenses and earnings combined</div></article>`;
}
function renderBreakdown() {
  const summary = totals(allTransactions); const balance = summary.earning - summary.expense;
  $('#breakdown-balance').textContent = money(balance); $('#breakdown-earnings').textContent = money(summary.earning); $('#breakdown-expenses').textContent = money(summary.expense);
  const denominator = summary.expense + summary.earning;
  $('#balance-progress').style.width = `${denominator ? Math.max(0, Math.min(100, (summary.earning / denominator) * 100)) : 0}%`;
  const today = new Date().toISOString().slice(0, 10); const month = today.slice(0, 7);
  $('#monthly-expenses').textContent = money(totals(allTransactions.filter((row) => row.transaction_type === 'expense' && row.transaction_date.slice(0, 7) === month)).expense);
  $('#daily-expenses').textContent = money(totals(allTransactions.filter((row) => row.transaction_type === 'expense' && row.transaction_date === today)).expense);
}
function renderChart() {
  const inMonth = $('#chart-period').value === 'month';
  const rows = allTransactions.filter((item) => item.transaction_type === 'expense' && (!inMonth || item.transaction_date.slice(0, 7) === new Date().toISOString().slice(0, 7)));
  const categories = [['Food', 'food'], ['Travel', 'travel'], ['Others', 'others']];
  const values = categories.map(([name]) => rows.filter((row) => row.category === name).reduce((sum, row) => sum + Number(row.amount), 0));
  const max = Math.max(...values, 1);
  $('#category-chart').innerHTML = categories.map(([name, klass], index) => `<div class="bar-group"><span class="bar-value">${values[index] ? compactMoney(values[index]) : '—'}</span><div class="bar ${klass}" style="height:${values[index] ? Math.max(7, values[index] / max * 68) : 3}px"></div><span class="bar-label">${name}</span></div>`).join('');
  $('#chart-legend').innerHTML = categories.map(([name, klass]) => `<span class="legend-item"><i class="dot ${klass}"></i>${name}</span>`).join('');
}
function compactMoney(value) { return new Intl.NumberFormat('en-IN', { notation: 'compact', maximumFractionDigits: 1 }).format(value); }
function rowHTML(row, includeActions = false, admin = false) {
  const earning = row.transaction_type === 'earning';
  const owner = row.profiles?.full_name || allProfiles.find((profile) => profile.id === row.user_id)?.full_name || (row.user_id === currentUser?.id ? currentProfile?.full_name : 'Team member') || 'Team member';
  const icon = earning ? '↗' : row.category === 'Food' ? '◉' : row.category === 'Travel' ? '⌁' : '＋';
  return `<tr><td><div class="tx-cell"><span class="tx-icon ${earning ? 'earning' : ''}">${icon}</span><span><b>${safeText(row.description)}</b><small>${safeText(row.category)}</small></span></div></td><td>${friendlyDate(row.transaction_date)}</td><td><span class="category-pill">${safeText(row.category)}</span></td>${admin ? `<td>${safeText(owner)}</td>` : ''}<td><span class="type-label ${earning ? 'earning' : 'expense'}">${earning ? '↑ Earning' : '↓ Expense'}</span></td><td class="align-right ${earning ? 'amount-earning' : 'amount-expense'}">${earning ? '+' : '−'}${money(row.amount)}</td>${includeActions ? `<td><div class="row-actions"><button class="row-action edit-row" data-id="${row.id}" aria-label="Edit transaction">✎</button><button class="row-action delete-row" data-id="${row.id}" aria-label="Delete transaction">×</button></div></td>` : ''}</tr>`;
}
function renderRecent() {
  const rows = allTransactions.slice(0, 5);
  $('#recent-rows').innerHTML = rows.map((row) => rowHTML(row, false, false)).join('');
  $('#recent-empty').classList.toggle('hidden', rows.length > 0);
}
function populateCategoryFilter() {
  const select = $('#category-filter'); if (!select) return;
  const selected = select.value || 'all';
  const categories = [...new Set(allTransactions.map((row) => row.category))].sort();
  select.innerHTML = '<option value="all">All categories</option>' + categories.map((category) => `<option value="${safeText(category)}">${safeText(category)}</option>`).join('');
  select.value = categories.includes(selected) ? selected : 'all';
  const member = $('#member-filter');
  if (member) {
    const memberValue = member.value || 'all';
    member.innerHTML = '<option value="all">All members</option>' + allProfiles.map((profile) => `<option value="${profile.id}">${safeText(profile.full_name)}</option>`).join('');
    member.value = allProfiles.some((profile) => profile.id === memberValue) ? memberValue : 'all';
  }
}
function filteredRows() {
  const search = $('#search-input').value.trim().toLowerCase(); const type = $('#type-filter').value; const category = $('#category-filter').value;
  const from = $('#date-from').value; const to = $('#date-to').value;
  const member = $('#member-filter')?.value || 'all';
  return allTransactions.filter((row) => (!search || `${row.description} ${row.category} ${row.profiles?.full_name || ''}`.toLowerCase().includes(search)) && (member === 'all' || row.user_id === member) && (type === 'all' || row.transaction_type === type) && (category === 'all' || row.category === category) && (!from || row.transaction_date >= from) && (!to || row.transaction_date <= to));
}
function renderTransactions() {
  if (!$('#transaction-rows')) return;
  const admin = currentProfile?.role === 'admin'; const rows = filteredRows();
  $('#transaction-rows').innerHTML = rows.map((row) => rowHTML(row, row.user_id === currentUser.id, admin)).join('');
  $('#transaction-empty').classList.toggle('hidden', rows.length > 0);
  $('#empty-title').textContent = allTransactions.length && !rows.length ? 'No matching transactions' : 'No transactions found';
  $('#empty-copy').textContent = allTransactions.length && !rows.length ? 'Try changing your filters or search terms.' : 'Add a transaction to start building your financial history.';
  $$('.edit-row').forEach((button) => button.addEventListener('click', () => editTransaction(button.dataset.id)));
  $$('.delete-row').forEach((button) => button.addEventListener('click', () => deleteTransaction(button.dataset.id)));
}
function renderMembers() {
  const summaries = new Map();
  allProfiles.filter((profile) => profile.role === 'member').forEach((profile) => summaries.set(profile.id, { profile, expense: 0, earning: 0, count: 0 }));
  allTransactions.forEach((row) => { const item = summaries.get(row.user_id); if (item) { item[row.transaction_type] += Number(row.amount); item.count += 1; } });
  $('#member-rows').innerHTML = [...summaries.values()].map(({ profile, expense, earning, count }) => `<tr class="member-row" data-member="${profile.id}"><td><div class="member-name"><span class="avatar">${initials(profile.full_name)}</span><b>${safeText(profile.full_name)}</b></div></td><td class="member-email">${safeText(profile.email || '') || '—'}</td><td>${count}</td><td class="align-right">${money(expense)}</td><td class="align-right amount-earning">${money(earning)}</td><td class="align-right ${earning - expense >= 0 ? 'amount-earning' : 'amount-expense'}">${money(earning - expense)}</td></tr>`).join('');
  $$('.member-row').forEach((row) => row.addEventListener('click', () => {
    const profile = summaries.get(row.dataset.member)?.profile; if (!profile) return;
    navigate('transactions'); $('#search-input').value = ''; $('#category-filter').value = 'all'; $('#member-filter').value = profile.id;
    renderTransactions();
    $('#empty-title').textContent = `${profile.full_name} has no transactions`; $('#empty-copy').textContent = 'Transactions recorded by this member will appear here.';
  }));
}

function openModal(row = null) {
  $('#transaction-form').reset(); $('#modal-message').classList.add('hidden'); $('#transaction-id').value = row?.id || '';
  transactionType = row?.transaction_type || 'expense'; setTransactionType(transactionType);
  $('#modal-title').textContent = row ? 'Edit transaction' : 'Add transaction';
  $('#transaction-date').value = row?.transaction_date || new Date().toISOString().slice(0, 10);
  $('#transaction-amount').value = row?.amount || '';
  $('#transaction-description').value = row?.description || '';
  fillTransactionCategories(row?.category || null);
  $('#save-transaction').innerHTML = row ? 'Save changes <span>→</span>' : 'Save transaction <span>→</span>';
  $('#transaction-modal').classList.remove('hidden'); $('#transaction-date').focus();
}
function setTransactionType(type) {
  transactionType = type;
  $$('.type-option').forEach((button) => button.classList.toggle('active', button.dataset.type === type));
  fillTransactionCategories();
}
function fillTransactionCategories(selected = null) {
  const categories = transactionType === 'expense' ? EXPENSE_CATEGORIES : EARNING_CATEGORIES;
  $('#transaction-category').innerHTML = categories.map((item) => `<option value="${item}">${item}</option>`).join('');
  if (selected && categories.includes(selected)) $('#transaction-category').value = selected;
}
async function saveTransaction(event) {
  event.preventDefault();
  const button = $('#save-transaction'); button.disabled = true; button.textContent = 'Saving…';
  const id = $('#transaction-id').value;
  const amount = Number($('#transaction-amount').value);
  const payload = { user_id: currentUser.id, transaction_type: transactionType, category: $('#transaction-category').value, amount, description: $('#transaction-description').value.trim(), transaction_date: $('#transaction-date').value };
  try {
    if (!Number.isFinite(amount) || amount <= 0) throw new Error('Enter an amount greater than zero.');
    if (!payload.description || payload.description.length > 240) throw new Error('Enter a description of 1 to 240 characters.');
    if (!payload.transaction_date || payload.transaction_date > new Date().toISOString().slice(0, 10)) throw new Error('Choose a valid transaction date (today or earlier).');
    const result = id ? await supabase.from('transactions').update(payload).eq('id', id).eq('user_id', currentUser.id).select().single() : await supabase.from('transactions').insert(payload).select().single();
    if (result.error) throw result.error;
    const saved = result.data;
    const index = allTransactions.findIndex((row) => row.id === saved.id);
    if (index >= 0) allTransactions[index] = { ...allTransactions[index], ...saved }; else allTransactions.push(saved);
    allTransactions.sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.created_at.localeCompare(a.created_at));
    $('#transaction-modal').classList.add('hidden'); renderAll(); showToast(id ? 'Transaction updated.' : 'Transaction added.');
  } catch (error) { showNotice($('#modal-message'), friendlyError(error)); }
  finally { button.disabled = false; button.innerHTML = id ? 'Save changes <span>→</span>' : 'Save transaction <span>→</span>'; }
}
function editTransaction(id) {
  const row = allTransactions.find((item) => item.id === id);
  if (!row || row.user_id !== currentUser.id) return showToast('You can only edit your own transactions.', true);
  openModal(row);
}
async function deleteTransaction(id) {
  const row = allTransactions.find((item) => item.id === id);
  if (!row || row.user_id !== currentUser.id) return showToast('You can only delete your own transactions.', true);
  if (!window.confirm(`Delete “${row.description}” (${money(row.amount)})? This cannot be undone.`)) return;
  const { error } = await supabase.from('transactions').delete().eq('id', id).eq('user_id', currentUser.id);
  if (error) return showToast(friendlyError(error), true);
  allTransactions = allTransactions.filter((item) => item.id !== id); renderAll(); showToast('Transaction deleted.');
}
function navigate(page) {
  if (page === 'members' && currentProfile?.role !== 'admin') page = 'overview';
  $$('.page').forEach((section) => { const active = section.id === `page-${page}`; section.classList.toggle('hidden', !active); section.classList.toggle('active', active); });
  $$('.nav-link').forEach((link) => link.classList.toggle('active', link.dataset.page === page));
  const label = page[0].toUpperCase() + page.slice(1); $('#page-name').textContent = label; $('#top-mobile-title').textContent = label;
  $('#sidebar').classList.remove('open');
}
function exportCSV(rows, filename) {
  if (!rows.length) return showToast('There are no transactions to export.', true);
  const fields = ['Date', 'Member', 'Type', 'Category', 'Description', 'Amount'];
  const csv = [fields, ...rows.map((row) => [row.transaction_date, row.profiles?.full_name || allProfiles.find((item) => item.id === row.user_id)?.full_name || currentProfile.full_name, row.transaction_type, row.category, row.description, Number(row.amount).toFixed(2)])]
    .map((line) => line.map((value) => `"${String(value ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const blob = new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }); const url = URL.createObjectURL(blob); const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.click(); URL.revokeObjectURL(url);
}
async function signOut() { await supabase.auth.signOut(); currentUser = null; currentProfile = null; allTransactions = []; appView.classList.add('hidden'); authView.classList.remove('hidden'); $('#auth-form').reset(); setAuthMode('login'); }

function bindEvents() {
  $('#auth-form').addEventListener('submit', onAuthSubmit);
  $('#auth-switch').addEventListener('click', () => setAuthMode(authMode === 'login' ? 'register' : 'login'));
  $('#sign-out').addEventListener('click', signOut); $('#header-user').addEventListener('click', signOut);
  $$('.nav-link').forEach((button) => button.addEventListener('click', () => navigate(button.dataset.page)));
  $$('[data-goto="transactions"]').forEach((button) => button.addEventListener('click', () => navigate('transactions')));
  $('#menu-toggle').addEventListener('click', () => $('#sidebar').classList.toggle('open'));
  $('#add-transaction').addEventListener('click', () => openModal()); $('#add-transaction-2').addEventListener('click', () => openModal());
  $('#modal-close').addEventListener('click', () => $('#transaction-modal').classList.add('hidden')); $('#cancel-modal').addEventListener('click', () => $('#transaction-modal').classList.add('hidden'));
  $('#transaction-modal').addEventListener('click', (event) => { if (event.target === $('#transaction-modal')) $('#transaction-modal').classList.add('hidden'); });
  $('#transaction-form').addEventListener('submit', saveTransaction);
  $$('.type-option').forEach((button) => button.addEventListener('click', () => setTransactionType(button.dataset.type)));
  ['search-input', 'member-filter', 'type-filter', 'category-filter', 'date-from', 'date-to'].forEach((id) => $(`#${id}`).addEventListener('input', renderTransactions));
  $('#chart-period').addEventListener('change', renderChart);
  $('#export-csv').addEventListener('click', () => exportCSV(filteredRows(), 'nxgen-transactions.csv'));
  $('#members-export').addEventListener('click', () => exportCSV(allTransactions, 'nxgen-team-transactions.csv'));
  document.addEventListener('keydown', (event) => { if (event.key === 'Escape') { $('#transaction-modal').classList.add('hidden'); $('#sidebar').classList.remove('open'); } });
}

function init() {
  bindEvents(); setAuthMode('login');
  if (!SUPABASE_URL || !SUPABASE_ANON_KEY) {
    $('#config-note').textContent = 'Supabase is not configured for this deployment. Set SUPABASE_URL and SUPABASE_ANON_KEY in your hosting service, then rebuild and redeploy.';
    $('#config-note').classList.remove('hidden'); $('#auth-submit').disabled = true; $('#auth-switch').disabled = true; return;
  }
  if (!window.supabase?.createClient) { showNotice($('#auth-message'), 'Could not load the Supabase client. Check your internet connection and refresh.'); return; }
  supabase = window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'SIGNED_OUT') { currentUser = null; currentProfile = null; appView.classList.add('hidden'); authView.classList.remove('hidden'); }
    if (event === 'SIGNED_IN' && session?.user && !currentProfile) loadWorkspace(session.user);
  });
  supabase.auth.getSession().then(({ data: { session }, error }) => {
    if (error) showNotice($('#auth-message'), friendlyError(error));
    else if (session?.user && !currentProfile) loadWorkspace(session.user);
  }).catch((error) => showNotice($('#auth-message'), friendlyError(error)));
}
document.addEventListener('DOMContentLoaded', init);
