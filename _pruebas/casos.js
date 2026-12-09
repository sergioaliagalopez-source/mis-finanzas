/* Casos de prueba de los cálculos de MyFinance.
   Este archivo corre ADENTRO de la app (lo carga correr.js), así usa las mismas funciones y el mismo estado S.
   Cada caso arranca con datos inventados (fresh), con "hoy" fijo en el 15/11/2026 a las 12:00, y no guarda nada.
   Tipo de cambio de prueba: 1 USD = Bs 10 (así los montos son fáciles de seguir). */
(function () {
  // Nada de lo que pase acá se guarda, sincroniza ni busca en internet
  save = () => {};
  syncPriceHistory = () => {};
  refreshAll = async () => {};

  const RealDate = Date;
  function setNow(iso) {
    const t = RealDate.parse(iso);
    window.Date = class extends RealDate {
      constructor(...a) { if (a.length) super(...a); else super(t); }
      static now() { return t; }
    };
  }
  const realNow = () => { window.Date = RealDate; };
  const HOY = '2026-11-15T12:00:00';

  const acc = (id, name, currency, balance, type = 'banco') => ({ id, name, type, institution: '', currency, balance, apy: 0, apySource: 'manual', apyOffset: 0, apyAccrue: false });
  function fresh() {
    S = migrate(defaultState());
    S.accounts = [acc('bs', 'Banco', 'BOB', 20000), acc('ef', 'Efectivo', 'BOB', 2000, 'efectivo'), acc('us', 'Dólares', 'USD', 0)];
    S.settings.localCurrency = 'BOB';
    S.settings.rates = { USD: 1, BOB: 10 };
    S.settings.saveRate = 10;
    S.rateLog = [];
    for (const k of ['recurring', 'transactions', 'scheduled', 'loans', 'goals', 'holdings', 'customCats']) S[k] = [];
    delete S.catKind;
  }
  let n = 0;
  const tx = (o) => { const t = { id: `t${++n}`, created: `${o.date}T10:00:00Z`, time: '10:00', accountId: 'bs', note: o.category || '', ...o }; S.transactions.push(t); return t; };
  const rec = (o) => { const r = { id: `r${++n}`, currency: 'BOB', accountId: 'bs', startMonth: '2026-01', sure: true, ...o }; S.recurring.push(r); return r; };

  // Base de casi todos los casos: sueldo Bs 10.000 (ya entró), alquiler Bs 3.000 (pagado), internet Bs 300 (falta, día 20)
  function base() {
    fresh();
    const sueldo = rec({ type: 'ingreso', name: 'Sueldo', amount: 10000, category: 'Sueldo', day: 5 });
    const alq = rec({ type: 'gasto', name: 'Alquiler', amount: 3000, category: 'Vivienda / alquiler', day: 10 });
    const net = rec({ type: 'gasto', name: 'Internet', amount: 300, category: 'Servicios', day: 20 });
    tx({ type: 'ingreso', date: '2026-11-05', amount: 10000, category: 'Sueldo', recurringId: sueldo.id });
    tx({ type: 'gasto', date: '2026-11-10', amount: 3000, category: 'Vivienda / alquiler', recurringId: alq.id });
    return { sueldo, alq, net };
  }

  // Comparaciones (los números se comparan con 1 centavo de tolerancia)
  function eq(actual, expected, what) {
    const ok = typeof expected === 'number' ? Math.abs(Number(actual) - expected) < 0.01 : JSON.stringify(actual) === JSON.stringify(expected);
    if (!ok) throw new Error(`${what}: se esperaba ${JSON.stringify(expected)} y dio ${JSON.stringify(actual)}`);
  }
  function yes(cond, what) { if (!cond) throw new Error(what); }

  const casos = [];
  const caso = (grupo, nombre, fn) => casos.push({ grupo, nombre, fn });
  const usd = (bs) => bs / 10;

  /* ---------------- Hoy podés gastar ---------------- */
  const G1 = 'Hoy podés gastar';
  caso(G1, 'Descuenta fijos (pagados y pendientes) y el ahorro de lo que entra', () => {
    base();
    const p = spendPlan();
    eq(p.income, usd(10000), 'Lo que entra');
    eq(p.fixed, usd(3000 + 300), 'Fijos');
    eq(p.save, usd(1000), 'Ahorro (10%)');
    eq(p.budget, usd(10000 - 3300 - 1000), 'Para gastos variables');
    eq(p.reserved, usd(300), 'Separado para pagos pendientes (sólo internet)');
  });
  caso(G1, 'Reparte lo que queda entre los días que faltan (incluido hoy)', () => {
    base();
    tx({ type: 'gasto', date: '2026-11-03', amount: 500, category: 'Supermercado' });
    tx({ type: 'gasto', date: '2026-11-15', amount: 200, category: 'Comida y salidas' });
    const p = spendPlan();
    eq(p.daysLeft, 16, 'Días que quedan (15 al 30)');
    eq(p.spentBefore, usd(500), 'Gastado antes de hoy');
    eq(p.spentToday, usd(200), 'Gastado hoy');
    eq(p.perDay, (usd(5700) - usd(500)) / 16, 'Por día');
    eq(p.todayLeft, (usd(5700) - usd(500)) / 16 - usd(200), 'Hoy podés gastar');
    eq(p.monthLeft, usd(5700 - 700), 'Lo que queda del mes');
  });
  caso(G1, 'Los fijos, programados, inversiones y transferencias no cuentan como gasto variable', () => {
    base();
    tx({ type: 'gasto', date: '2026-11-04', amount: 100, category: 'Otros gastos', scheduledId: 'sX' });
    tx({ type: 'gasto', date: '2026-11-04', amount: 900, category: 'Compra de inversión', investment: true });
    tx({ type: 'transferencia', date: '2026-11-04', amount: 400, accountId: 'bs', toAccountId: 'ef' });
    tx({ type: 'gasto', date: '2026-11-04', amount: 50, category: 'Transporte' });
    eq(spendPlan().spentBefore, usd(50), 'Sólo el transporte es gasto variable');
  });
  caso(G1, 'Un programado de este mes se descuenta; uno de otro mes, no', () => {
    base();
    S.scheduled.push({ id: 's1', created: '2026-11-01', name: 'Matrícula', date: '2026-11-25', amount: 400, currency: 'BOB', accountId: 'bs', category: 'Educación' });
    S.scheduled.push({ id: 's2', created: '2026-11-01', name: 'Trámite', date: '2026-12-10', amount: 900, currency: 'BOB', accountId: 'bs', category: 'Otros gastos' });
    const p = spendPlan();
    eq(p.sched, usd(400), 'Programados del mes');
    eq(p.budget, usd(10000 - 3300 - 1000 - 400), 'Para gastos variables');
  });
  caso(G1, 'Un ingreso "a veces" no se cuenta hasta que entra (salvo que lo prendas)', () => {
    base();
    const extra = rec({ type: 'ingreso', name: 'Trabajo ocasional', amount: 2000, category: 'Freelance', day: 20, sure: false });
    eq(spendPlan().income, usd(10000), 'Sin contar el ingreso a veces');
    extra.countInPlan = true;
    eq(spendPlan().income, usd(12000), 'Prendido a mano');
  });
  caso(G1, 'Un fijo semanal cuenta sólo las veces que faltan en el mes', () => {
    base();
    // Jueves de noviembre 2026: 5, 12, 19 y 26. Hoy es 15: faltan el 19 y el 26
    rec({ type: 'gasto', name: 'Cuota semanal', amount: 50, category: 'Otros gastos', freq: 'semanal', weekday: 4, startDate: '2026-01-01', day: null });
    eq(spendPlan().fixed, usd(3300 + 100), 'Fijos con 2 semanas pendientes');
  });

  /* ---------------- Facturas de un mes pagadas en otro ---------------- */
  const G2 = 'Facturas de un mes pagadas en otro';
  function luz() {
    base();
    // Luz: monto que cambia, la factura de cada mes se paga el 1 del mes siguiente
    const r = rec({ type: 'gasto', name: 'Luz', amount: 250, category: 'Servicios', day: 1, variable: true, payNext: true, startMonth: '2026-09' });
    tx({ type: 'gasto', date: '2026-10-01', amount: 240, category: 'Servicios', recurringId: r.id, forMonth: '2026-09' });
    return r;
  }
  caso(G2, 'El pago queda como factura del mes anterior si esa sigue sin pagar', () => {
    const r = luz();
    eq(prevBillUnpaid(r, '2026-11'), '2026-10', 'Factura sin pagar');
    const t = registerRecurring(r, { date: '2026-11-15', amount: 260 });
    eq(t.forMonth, '2026-10', 'Mes de la factura');
    eq(recurringTx(r, '2026-10')?.id, t.id, 'La factura de octubre quedó pagada');
    eq(recurringTx(r, '2026-11') || null, null, 'La de noviembre sigue pendiente');
  });
  caso(G2, 'Ese pago no se descuenta otra vez del presupuesto de noviembre', () => {
    const r = luz();
    registerRecurring(r, { date: '2026-11-15', amount: 260 });
    const p = spendPlan();
    // Noviembre: alquiler pagado + internet + luz de noviembre pendiente (promedio de 240 y 260 = 250)
    eq(p.fixed, usd(3300 + 250), 'Fijos de noviembre');
    eq(p.items.fixed.filter((x) => x.state === 'late').length, 0, 'Sin facturas vencidas');
  });
  caso(G2, 'Pagos: la factura de octubre aparece pagada y la de noviembre como "el mes que viene"', () => {
    const r = luz();
    registerRecurring(r, { date: '2026-11-15', amount: 260 });
    const list = payablesFor('2026-11');
    eq(list.find((x) => x.key === `r|${r.id}|2026-10`)?.state, 'paid', 'Factura de octubre');
    eq(list.find((x) => x.key === `r|${r.id}|2026-11`)?.state, 'next', 'Factura de noviembre');
  });
  caso(G2, 'Pagos: una factura del mes pasado que ya pagaste el mes pasado no vuelve a aparecer', () => {
    const r = luz();
    // La de octubre se pagó antes de tiempo, el 28 de octubre
    tx({ type: 'gasto', date: '2026-10-28', amount: 250, category: 'Servicios', recurringId: r.id });
    const list = payablesFor('2026-11');
    eq(list.some((x) => x.key === `r|${r.id}|2026-10`), false, 'La factura de octubre no figura en noviembre');
    eq(spendPlan().items.fixed.filter((x) => x.state === 'late').length, 0, 'Sin facturas vencidas');
  });
  caso(G2, 'Al editar la fecha de un pago sigue siendo la factura de su mes', () => {
    const r = luz();
    const t = registerRecurring(r, { date: '2026-11-15', amount: 260 });
    const bm = movedPay(r, t, '2026-11-03');
    t.date = '2026-11-03';
    keepBill(t, bm);
    eq(t.forMonth, '2026-10', 'Sigue siendo de octubre');
  });

  /* ---------------- Vencidos ---------------- */
  const G3 = 'Vencidos';
  caso(G3, 'Una factura del mes pasado vencida sin pagar queda separada este mes', () => {
    const r = luz();
    const p = spendPlan();
    const late = p.items.fixed.filter((x) => x.state === 'late');
    eq(late.length, 1, 'Facturas vencidas');
    eq(late[0].usd, usd(240), 'Monto estimado (promedio de lo pagado)');
    yes(late[0].name.includes('octubre'), `Dice de qué mes es (${late[0].name})`);
    eq(p.reserved, usd(300 + 240 + 240), 'Separado: internet + luz de noviembre + luz de octubre');
  });
  function prestamo(pagos) {
    base();
    S.loans.push({ id: 'L1', dir: 'debo', person: 'Banco', amount: 6000, currency: 'BOB', date: '2026-08-15', cuotas: 6, rate: 0, firstDue: '2026-09-15', payments: pagos });
  }
  caso(G3, 'Una cuota de préstamo vencida sigue separada hasta pagarla', () => {
    prestamo([{ id: 'p1', date: '2026-09-15', amount: 1000 }]);
    const items = spendPlan().items.loans;
    eq(items.map((x) => [x.state, Math.round(x.usd * 10)]), [['late', 1000], ['pend', 1000]], 'Cuota de octubre (vencida) y de noviembre');
    eq(spendPlan().loanDue, usd(2000), 'Cuotas a separar');
  });
  caso(G3, 'Al pagar la cuota vencida, cuenta para su mes y queda sólo la de noviembre', () => {
    prestamo([{ id: 'p1', date: '2026-09-15', amount: 1000 }, { id: 'p2', date: '2026-11-15', amount: 1000 }]);
    const p = spendPlan();
    eq(p.items.loans.filter((x) => x.state === 'late').length, 0, 'Sin cuotas vencidas');
    eq(p.loanDue, usd(1000), 'Cuota de noviembre');
  });
  caso(G3, 'Un pago parcial de la cuota del mes separa sólo lo que falta', () => {
    prestamo([{ id: 'p1', date: '2026-09-15', amount: 1000 }, { id: 'p2', date: '2026-11-10', amount: 1000 }, { id: 'p3', date: '2026-11-12', amount: 300 }]);
    const p = spendPlan();
    eq(p.loanDue, usd(1000), 'Cuota de noviembre (300 pagado + 700 que falta)');
    eq(p.reserved, usd(300 + 700), 'Separado: internet + lo que falta de la cuota');
  });
  caso(G3, 'Un programado vencido de un mes anterior sigue separado', () => {
    base();
    S.scheduled.push({ id: 's1', created: '2026-10-01', name: 'Trámite', date: '2026-10-20', amount: 400, currency: 'BOB', accountId: 'bs', category: 'Otros gastos' });
    const late = spendPlan().items.sched.filter((x) => x.state === 'late');
    eq(late.length, 1, 'Programados vencidos');
    eq(spendPlan().sched, usd(400), 'Separado');
  });

  /* ---------------- Compras P2P ---------------- */
  const G4 = 'Compras y ventas P2P';
  const usdt = () => ({ id: 'h1', symbol: 'USDT', name: 'Tether', assetType: 'cripto', quantity: 0, avgCost: 0, price: 1, trades: [] });
  caso(G4, 'Con el total en Bs se descuenta exactamente eso y se guarda el tipo de cambio', () => {
    fresh();
    const f = tradeTxFields(usdt(), { side: 'compra', date: '2026-11-15', qty: 100, price: 1, fee: 0, local: { amount: 1050, cur: 'BOB' } }, S.accounts[0]);
    eq(f.amount, 1050, 'Monto descontado');
    eq(f.type, 'gasto', 'Tipo');
    eq(f.fxRate, 10.5, 'Tipo de cambio guardado');
    yes(f.note.includes('Bs 10,50 por USDT'), `El detalle muestra el tipo de cambio (${f.note})`);
  });
  caso(G4, 'Sin el total en Bs se convierte al tipo de cambio de la app (como antes)', () => {
    fresh();
    const f = tradeTxFields(usdt(), { side: 'compra', date: '2026-11-15', qty: 100, price: 1, fee: 0 }, S.accounts[0]);
    eq(f.amount, 1000, 'Monto al tipo de cambio de la app');
    eq(f.fxRate ?? null, null, 'Sin tipo de cambio propio');
  });
  caso(G4, 'Una venta acredita lo recibido; la comisión se resta en dólares', () => {
    fresh();
    eq(tradeUSD({ side: 'venta', qty: 50, price: 1, fee: 1 }), 49, 'Dólares netos de la venta');
    const f = tradeTxFields(usdt(), { side: 'venta', date: '2026-11-15', qty: 50, price: 1, fee: 1, local: { amount: 520, cur: 'BOB' } }, S.accounts[0]);
    eq([f.type, f.amount], ['ingreso', 520], 'Entra lo recibido');
  });
  caso(G4, 'El total en Bs no se usa si la cuenta es de otra moneda', () => {
    fresh();
    const f = tradeTxFields(usdt(), { side: 'compra', date: '2026-11-15', qty: 100, price: 1, fee: 0, local: { amount: 1050, cur: 'BOB' } }, S.accounts[2]);
    eq(f.amount, 100, 'Cuenta en dólares: 100 USD');
  });
  caso(G4, 'Promedio de compra: cuenta compras P2P y pases de Bs a dólares', () => {
    fresh();
    const h = usdt();
    h.trades.push({ id: 'a', date: '2026-11-01', side: 'compra', qty: 100, price: 1, fee: 0, local: { amount: 1050, cur: 'BOB' } });
    S.holdings.push(h);
    tx({ type: 'transferencia', date: '2026-11-10', amount: 515, accountId: 'bs', toAccountId: 'us', toAmount: 50 });
    const buys = dollarDeals().filter((d) => d.side === 'compra');
    eq(buys.length, 2, 'Compras');
    eq(buys.reduce((s, d) => s + d.local, 0) / buys.reduce((s, d) => s + d.usd, 0), 1565 / 150, 'Promedio Bs por dólar');
  });

  /* ---------------- Regla 50/30/20 y tipos de gasto ---------------- */
  const G5 = 'Regla 50/30/20 y tipos de gasto';
  caso(G5, 'Necesidad o gusto: la lista de siempre y lo que cambies', () => {
    fresh();
    eq([isNeed('Supermercado'), isNeed('Ocio'), isNeed('Mascotas')], [true, false, false], 'Por defecto');
    S.catKind = { map: { Ocio: 'need', Supermercado: 'want' }, u: '2026-11-15T00:00:00Z' };
    eq([isNeed('Supermercado'), isNeed('Ocio')], [false, true], 'Cambiado a mano');
  });
  caso(G5, 'Necesidades + gustos = gasto total, y ahorro = lo que entra − lo que gastás', () => {
    base();
    tx({ type: 'gasto', date: '2026-11-03', amount: 1500, category: 'Supermercado' });
    tx({ type: 'gasto', date: '2026-11-04', amount: 800, category: 'Ocio' });
    S.settings.anPeriod = 1;
    const a = analyze(1, S.transactions);
    const needs = a.byCat.filter(([c]) => isNeed(c)).reduce((s, [, v]) => s + v, 0);
    const wants = a.byCat.filter(([c]) => !isNeed(c)).reduce((s, [, v]) => s + v, 0);
    eq(needs, usd(3000 + 1500), 'Necesidades (alquiler + súper)');
    eq(wants, usd(800), 'Gustos (ocio)');
    eq(needs + wants, a.expense, 'Suman el gasto total');
    eq(a.saving, usd(10000 - 5300), 'Ahorro');
  });
  caso(G5, 'Fijo, variable y ocasional: cada gasto en un solo tipo y suman el total', () => {
    base();
    tx({ type: 'gasto', date: '2026-11-03', amount: 500, category: 'Supermercado' });
    tx({ type: 'gasto', date: '2026-11-04', amount: 400, category: 'Educación', scheduledId: 's1' });
    tx({ type: 'gasto', date: '2026-11-04', amount: 900, category: 'Compra de inversión', investment: true });
    const k = kindSplit(['2026-11']);
    eq([k.fijo, k.variable, k.ocasional], [usd(3000), usd(500), usd(400)], 'Fijos, variables, ocasionales');
    eq(k.fijo + k.variable + k.ocasional, monthStats('2026-11').expense, 'Suman el gasto del mes (sin inversiones)');
  });

  /* ---------------- Avisos y rendimiento ---------------- */
  const G6 = 'Avisos y rendimiento';
  caso(G6, 'Avisa una vez si la fecha es futura o la cuenta queda en negativo', () => {
    fresh();
    const w = txWarnings({ type: 'gasto', amount: 25000, accountId: 'bs', date: '2026-11-20', category: 'Compras' });
    yes(w.some((x) => x.includes('futura')), 'Aviso de fecha futura');
    yes(w.some((x) => x.includes('negativo')), 'Aviso de saldo negativo');
    yes(typeof confirmOnce('k1', w) === 'string', 'La primera vez avisa');
    eq(confirmOnce('k1', w), null, 'La segunda vez deja guardar');
  });
  caso(G6, 'La caché de cálculos da exactamente lo mismo que calcular de cero', () => {
    prestamo([{ id: 'p1', date: '2026-09-15', amount: 1000 }]);
    const r = rec({ type: 'gasto', name: 'Luz', amount: 250, category: 'Servicios', day: 1, variable: true, payNext: true, startMonth: '2026-09' });
    registerRecurring(r, { date: '2026-11-15', amount: 260 });
    const snap = () => JSON.stringify([spendPlan(), payablesFor(), cashForecast(45), totals(), monthStats('2026-11')]);
    eq(withPass(snap), snap(), 'Con y sin caché');
  });

  caso(G6, 'El modo simple sólo esconde pantallas: los cálculos son los mismos', () => {
    prestamo([{ id: 'p1', date: '2026-09-15', amount: 1000 }]);
    const snap = () => JSON.stringify([spendPlan(), payablesFor(), cashForecast(45), totals()]);
    const before = snap();
    localStorage.setItem(MODE_KEY, 'simple');
    try {
      yes(isSimple(), 'Quedó en modo simple');
      eq(snap(), before, 'Mismos números en simple y avanzado');
      yes(!SIMPLE_VIEWS.has('prestamos') && SIMPLE_VIEWS.has('pagos'), 'Préstamos escondido, Pagos visible');
    } finally { localStorage.removeItem(MODE_KEY); }
  });

  /* ---------------- Apartados para gastos anuales ---------------- */
  const G8 = 'Apartados para gastos anuales';
  // Seguro anual de Bs 1.200 que vence el 10 de junio, creado en diciembre 2026 (apartar de diciembre a junio = 7 meses)
  function seguro(extra = {}) {
    base();
    return rec({ type: 'gasto', name: 'Seguro', amount: 1200, category: 'Otros gastos', freq: 'anual', month: 6, day: 10, startMonth: '2026-12', fundFrom: '2026-12', ...extra });
  }
  caso(G8, 'Cada mes del ciclo se aparta lo mismo (monto ÷ meses hasta que vence)', () => {
    setNow('2027-02-15T12:00:00');
    seguro();
    const p = spendPlan();
    eq(p.funds, usd(1200) / 7, 'Apartado de febrero');
    eq(p.fundSaving, usd(1200) / 7, 'Se muestra como apartado del mes');
    eq(p.items.funds[0].saved, (usd(1200) / 7) * 3, 'Llevás juntado (dic, ene y feb)');
    const pendOf = (q) => [...q.items.fixed, ...q.items.sched, ...q.items.loans].filter((x) => x.state === 'pend' || x.state === 'late').reduce((s, x) => s + x.usd, 0);
    eq(p.reserved, pendOf(p), 'No es un pago pendiente: no suma a lo separado para pagos');
  });
  caso(G8, 'Descuenta el apartado de lo que podés gastar', () => {
    setNow('2027-02-15T12:00:00');
    const r = seguro();
    const con = spendPlan().budget;
    r.fund = false;
    const sin = spendPlan().budget;
    eq(sin - con, usd(1200) / 7, 'Diferencia de presupuesto');
  });
  caso(G8, 'El mes en que vence sólo resta lo que falta, no el monto entero', () => {
    setNow('2027-06-15T12:00:00');
    seguro();
    const p = spendPlan();
    eq(p.funds, usd(1200) / 7, 'Lo que falta (la última parte)');
    eq(p.items.funds[0].state, 'late', 'Venció el 10 y no se pagó');
    eq(p.items.fixed.some((x) => x.name.includes('Seguro')), false, 'No se cuenta otra vez en Fijos');
    const pendOf = (q) => [...q.items.fixed, ...q.items.sched, ...q.items.loans].filter((x) => x.state === 'pend' || x.state === 'late').reduce((s, x) => s + x.usd, 0);
    eq(p.reserved - pendOf(p), usd(1200) / 7, 'Lo que falta del seguro queda separado');
  });
  caso(G8, 'Si se pagó más de lo previsto, ese mes absorbe la diferencia', () => {
    setNow('2027-06-15T12:00:00');
    const r = seguro();
    tx({ type: 'gasto', date: '2027-06-10', amount: 1300, category: 'Otros gastos', recurringId: r.id });
    const p = spendPlan();
    eq(p.funds, usd(1300) - (usd(1200) / 7) * 6, 'Pagado menos lo ya apartado');
    eq(p.items.funds[0].state, 'ok', 'Pagado');
    eq(p.items.fixed.some((x) => x.name.includes('Seguro')), false, 'El pago no se descuenta dos veces');
  });
  caso(G8, 'Pagado antes de que venza: los meses siguientes ya no apartan', () => {
    setNow('2027-05-15T12:00:00');
    const r = seguro();
    tx({ type: 'gasto', date: '2027-04-20', amount: 1200, category: 'Otros gastos', recurringId: r.id });
    eq(spendPlan().funds, 0, 'Mayo: nada que apartar');
    setNow('2027-06-15T12:00:00');
    const p = spendPlan();
    eq(p.funds, 0, 'Junio: nada que apartar');
    eq(p.items.fixed.some((x) => x.name.includes('Seguro')), false, 'Ni pendiente en Fijos');
  });
  caso(G8, 'El año siguiente aparta en 12 partes', () => {
    setNow('2027-08-15T12:00:00');
    seguro();
    eq(spendPlan().funds, usd(1200) / 12, 'Apartado de agosto');
  });
  caso(G8, 'Apagado en el fijo: funciona como antes (todo el mes que vence)', () => {
    setNow('2027-06-05T12:00:00');
    seguro({ fund: false });
    const p = spendPlan();
    eq(p.funds, 0, 'Sin apartado');
    eq(p.fixed, usd(3300 + 1200), 'El seguro entero en Fijos');
    setNow('2027-02-15T12:00:00');
    eq(spendPlan().funds, 0, 'Febrero: nada');
  });
  caso(G8, 'Pagos sigue mostrando el pago entero cuando vence', () => {
    setNow('2027-06-05T12:00:00');
    const r = seguro();
    const it = payablesFor('2027-06').find((x) => x.name === 'Seguro');
    yes(it, 'El seguro figura en Pagos');
    eq(it.amount, 1200, 'Monto entero');
    yes(r.fund !== false, 'Con apartado');
  });
  caso(G8, 'Antes de que empiece el apartado (este mes) no cambia nada', () => {
    seguro({ fundFrom: undefined, startMonth: '2026-01' });
    eq(spendPlan().funds, 0, 'Noviembre 2026: todavía no aparta');
    eq(fundMeta(S.recurring.find((x) => x.name === 'Seguro')), ' · se aparta desde diciembre', 'Aviso en Fijos');
  });

  /* ---------------- Inversiones: intereses, recompensas y dividendos ---------------- */
  const G9 = 'Inversiones: intereses y dividendos';
  // BTC a US$ 50.000 hoy, con una compra de 0,1 a US$ 40.000
  function btc(compras = [{ id: 'b1', date: '2026-10-01', side: 'compra', qty: 0.1, price: 40000, fee: 0 }]) {
    fresh();
    const h = { id: 'h1', symbol: 'BTC', name: 'Bitcoin', assetType: 'cripto', platform: 'Exchange', quantity: 0, avgCost: 0, price: 50000, trades: [] };
    S.holdings.push(h);
    const err = changeTrades(h, (list) => [...list, ...compras]);
    if (err) throw new Error(err);
    return h;
  }
  caso(G9, 'Las compras, ventas y ajustes se calculan igual que antes', () => {
    const h = btc([
      { id: 'b1', date: '2026-10-01', side: 'compra', qty: 0.1, price: 40000, fee: 10 },
      { id: 'b2', date: '2026-10-05', side: 'compra', qty: 0.1, price: 60000, fee: 0 },
      { id: 's1', date: '2026-10-09', side: 'venta', qty: 0.05, price: 55000, fee: 0 },
      { id: 'a1', date: '2026-10-10', side: 'ajuste', qty: 0.01, price: 0, fee: 0 },
    ]);
    eq(h.avgCost, (4000 + 10 + 6000) / 0.2, 'Precio promedio');
    eq(h.quantity, 0.16, 'Cantidad');
    eq(holdingCost(h), 0.16 * ((4000 + 10 + 6000) / 0.2), 'Costo (como antes)');
    eq(h.freeQty ?? null, null, 'Sin unidades recibidas');
  });
  caso(G9, 'Un interés suma unidades sin cambiar el precio promedio ni lo invertido', () => {
    const h = btc();
    const r = addInvIncome(h, { kind: 'interes', date: '2026-11-10', qty: 0.001 });
    yes(r.trade, `Se registró (${r})`);
    eq(h.quantity, 0.101, 'Cantidad');
    eq(h.avgCost, 40000, 'Precio promedio sin cambios');
    eq(holdingCost(h), 4000, 'Lo invertido sin cambios');
    eq(holdingValue(h), 0.101 * 50000, 'El valor sí sube');
    eq(r.trade.usd, 50, 'Valor el día que llegó');
  });
  caso(G9, 'Un interés en USD se pasa a unidades con el precio', () => {
    const h = btc();
    addInvIncome(h, { kind: 'interes', date: '2026-11-10', usd: 50 });
    eq(h.quantity, 0.101, 'Cantidad (50 / 50.000 = 0,001)');
  });
  caso(G9, 'Una venta después de un interés saca en la misma proporción', () => {
    const h = btc();
    addInvIncome(h, { kind: 'interes', date: '2026-11-01', qty: 0.1 });
    changeTrades(h, (list) => [...list, { id: 's1', date: '2026-11-05', side: 'venta', qty: 0.1, price: 50000, fee: 0 }]);
    eq(h.quantity, 0.1, 'Cantidad');
    eq(h.freeQty, 0.05, 'La mitad de lo que queda es recibido');
    eq(h.avgCost, 40000, 'Precio promedio sin cambios');
    eq(holdingCost(h), 2000, 'Invertido: la mitad');
  });
  caso(G9, 'Dividendo en efectivo: entra a la cuenta como ingreso de inversión', () => {
    const h = btc();
    const before = spendPlan().income;
    const r = addInvIncome(h, { kind: 'dividendo', cash: true, date: '2026-11-10', usd: 12.5, accountId: 'us' });
    eq(S.accounts.find((a) => a.id === 'us').balance, 12.5, 'Saldo de la cuenta');
    const t = S.transactions.find((x) => x.tradeId === r.trade.id);
    eq([t.type, t.category, nonFlow(t)], ['ingreso', 'Dividendos', true], 'Movimiento');
    eq(h.quantity, 0.1, 'No cambia la cantidad');
    eq(spendPlan().income, before, 'No cuenta como plata para gastar');
  });
  caso(G9, 'Dividendo en efectivo a una cuenta en Bs: se convierte', () => {
    const h = btc();
    addInvIncome(h, { kind: 'dividendo', cash: true, date: '2026-11-15', usd: 10, accountId: 'bs' });
    eq(S.accounts.find((a) => a.id === 'bs').balance, 20000 + 100, 'Bs 100 más');
  });
  caso(G9, 'Al corregir un dividendo en efectivo, la cuenta queda con el monto nuevo', () => {
    const h = btc();
    const r = addInvIncome(h, { kind: 'dividendo', cash: true, date: '2026-11-10', usd: 12.5, accountId: 'us' });
    addInvIncome(h, { kind: 'dividendo', cash: true, date: '2026-11-10', usd: 20, accountId: 'us' }, r.trade);
    eq(S.accounts.find((a) => a.id === 'us').balance, 20, 'Saldo');
    eq(S.transactions.filter((x) => x.tradeId === r.trade.id).length, 1, 'Un solo movimiento');
  });
  caso(G9, 'Dividendo reinvertido: suma unidades sin costo', () => {
    const h = btc();
    addInvIncome(h, { kind: 'dividendo', date: '2026-11-10', qty: 0.002 });
    eq([h.quantity, h.freeQty, h.avgCost], [0.102, 0.002, 40000], 'Cantidad, recibido y precio promedio');
  });
  caso(G9, 'Ajustar a saldo real: si la plataforma muestra más, registra la diferencia', () => {
    const h = btc();
    const r = syncRealQty(h, 0.1012);
    eq(r.diff, 0.0012, 'Diferencia');
    eq([r.trade.side, r.trade.src], ['interes', 'saldo'], 'Registrada como interés');
    eq([h.quantity, h.avgCost], [0.1012, 40000], 'Cantidad nueva, mismo precio promedio');
  });
  caso(G9, 'Ajustar a saldo real: si muestra menos, avisa y no registra nada', () => {
    const h = btc();
    const r = syncRealQty(h, 0.09);
    yes(r.error && r.error.includes('MENOS'), 'Avisa');
    eq([h.quantity, h.trades.length], [0.1, 1], 'Nada cambió');
    eq(syncRealQty(h, 0.1).diff, 0, 'Si coincide, no hace nada');
  });
  caso(G9, 'Importación: "type" opcional (sin type = compra; el tipo de activo de antes sigue andando)', () => {
    fresh();
    const P = parseImport(JSON.stringify([
      { symbol: 'SPY', quantity: 1, avgCost: 500, purchaseDate: '2026-10-01' },
      { symbol: 'ETH', quantity: 2, avgCost: 3000, purchaseDate: '2026-10-02', type: 'cripto' },
      { symbol: 'BTC', type: 'interest', quantity: 0.001, date: '2026-11-01' },
      { symbol: 'SPY', type: 'dividend', total: 3.2, date: '2026-11-02' },
      { symbol: 'SPY', type: 'dividend', quantity: 0.01, date: '2026-11-03' },
      { symbol: 'SPY', type: 'sell', quantity: 0.5, avgCost: 520, date: '2026-11-04' },
      { symbol: 'BTC', type: 'interest', quantity: 0.001 },
    ]));
    eq(P.lots.map((l) => l.op), ['buy', 'buy', 'interest', 'dividend', 'dividend', 'sell'], 'Operaciones');
    eq(P.lots[1].type, 'cripto', 'Tipo de activo de antes');
    eq([P.lots[3].cash, P.lots[4].cash], [3.2, 0], 'Dividendo en efectivo / reinvertido');
    eq(P.bad.length, 1, 'Interés sin fecha: no se carga');
  });
  caso(G9, 'Importación: arma las operaciones correctas', () => {
    fresh();
    const P = parseImport(JSON.stringify([
      { symbol: 'SPY', quantity: 1, avgCost: 500, purchaseDate: '2026-10-01' },
      { symbol: 'SPY', type: 'dividend', quantity: 0.01, date: '2026-11-03' },
      { symbol: 'SPY', type: 'dividend', total: 3.2, date: '2026-11-02' },
      { symbol: 'SPY', type: 'sell', quantity: 0.5, avgCost: 520, date: '2026-11-04' },
    ]));
    const p = planImport({ k: 0, symbol: 'SPY', lots: P.lots, h: null }, {});
    eq(p.trades.map((t) => t.side), ['compra', 'dividendo', 'dividendo', 'venta'], 'Operaciones');
    eq(p.q, 0.51, 'Cantidad final');
    eq(p.avg, 500, 'Precio promedio (sólo de la compra)');
  });
  caso(G9, 'Informe: separa ganancia por precio de intereses/dividendos', () => {
    const h = btc();
    addInvIncome(h, { kind: 'interes', date: '2026-11-10', qty: 0.001 });
    addInvIncome(h, { kind: 'dividendo', cash: true, date: '2026-11-12', usd: 10 });
    const inc = invIncomeIn(h, '2026-11');
    eq([inc.units, inc.unitsUSD, inc.cash, inc.total], [0.001, 50, 10, 60], 'Ingresos del mes');
    eq(invIncomeIn(h, '2026-10').total, 0, 'Octubre: nada');
    const s = holdingSplit(h);
    eq(s.priceGain, 0.1 * (50000 - 40000), 'Ganancia por precio (sólo lo comprado)');
    eq(s.income, 0.001 * 50000 + 10, 'Ingresos por intereses/dividendos');
  });

  /* ---------------- Renta fija automática ---------------- */
  const G10 = 'Renta fija automática';
  const hold = (o) => { const h = { id: o.id || `h${++n}`, symbol: o.symbol, name: o.name || '', assetType: o.assetType || 'etf', platform: '', quantity: 1, avgCost: 1, price: 100, trades: [], ...o }; S.holdings.push(h); return h; };
  caso(G10, 'ETFs de bonos y letras del Tesoro van a renta fija por defecto', () => {
    fresh();
    hold({ id: 'a', symbol: 'SGOV' }); hold({ id: 'b', symbol: 'xyz1', name: 'iShares 0-3 Month Treasury Bond ETF' });
    hold({ id: 'c', symbol: 'VOO', name: 'Vanguard S&P 500 ETF' }); hold({ id: 'd', symbol: 'BNDX', name: 'Total International Bond', assetType: 'accion' });
    hold({ id: 'e', symbol: 'GLD', assetType: 'oro' });
    const cls = Object.fromEntries(planItems().filter((x) => x.sub !== 'cuenta').map((x) => [x.id, x.cls]));
    eq(cls, { a: 'fija', b: 'fija', c: 'variable', d: 'variable', e: 'diversificador' }, 'Categorías');
  });
  caso(G10, 'Lo que cambiaste a mano no se toca', () => {
    fresh();
    hold({ id: 'a', symbol: 'TLT' });
    S.plan = { classes: { a: 'variable' } };
    eq(planItems().find((x) => x.id === 'a').cls, 'variable', 'Sigue como la elegiste');
    eq(planItems().find((x) => x.id === 'a').def, 'fija', 'La automática sería renta fija');
  });

  /* ---------------- Importación sin duplicados ---------------- */
  const G11 = 'Importación sin duplicados';
  function conSpy(extra = []) {
    fresh();
    const h = hold({ id: 'spy', symbol: 'SPY', quantity: 0, avgCost: 0, price: 600 });
    changeTrades(h, () => [{ id: 'm1', date: '2026-10-01', side: 'compra', qty: 1, price: 500, fee: 0 }, ...extra]);
    return h;
  }
  const lines = (arr) => parseImport(JSON.stringify(arr)).lots;
  caso(G11, 'Nueva, ya existe, parecida y repetida en el texto', () => {
    conSpy();
    const L = lines([
      { symbol: 'SPY', quantity: 1, avgCost: 500, purchaseDate: '2026-10-01' },         // igual a la guardada
      { symbol: 'SPY', quantity: 1.003, avgCost: 500, purchaseDate: '2026-10-01' },     // misma fecha, cantidad casi igual
      { symbol: 'SPY', quantity: 1, avgCost: 500, purchaseDate: '2026-10-03' },         // misma, 2 días después
      { symbol: 'SPY', quantity: 2, avgCost: 520, purchaseDate: '2026-10-20' },         // nueva
      { symbol: 'SPY', quantity: 2, avgCost: 520, purchaseDate: '2026-10-20' },         // repetida en el texto
      { symbol: 'SPY', type: 'sell', quantity: 1, avgCost: 500, purchaseDate: '2026-10-01' }, // otra operación: nueva
    ]);
    const c = classifyImport(L);
    eq(L.map((l) => c.get(l.i).st), ['exists', 'similar', 'similar', 'new', 'exists', 'new'], 'Estados');
  });
  caso(G11, 'Tolerancias: 0,5% en cantidad y US$ 0,05 en total', () => {
    conSpy();
    const L = lines([{ symbol: 'SPY', quantity: 1.0001, avgCost: 499.99, purchaseDate: '2026-10-01' }, { symbol: 'SPY', quantity: 1, avgCost: 500.1, purchaseDate: '2026-10-01' }]);
    const c = classifyImport(L);
    eq(L.map((l) => c.get(l.i).st), ['exists', 'similar'], 'Dentro y fuera de la tolerancia');
  });
  caso(G11, 'Reemplazar todo lo importado: no compara ni conserva lo importado antes', () => {
    conSpy([{ id: 'i1', date: '2026-10-10', side: 'compra', qty: 3, price: 510, fee: 0, src: 'chat' }]);
    const L = lines([{ symbol: 'SPY', quantity: 3, avgCost: 510, purchaseDate: '2026-10-10' }]);
    eq(classifyImport(L).get(L[0].i).st, 'exists', 'Sin reemplazar: ya existe');
    eq(classifyImport(L, { replaceAll: true }).get(L[0].i).st, 'new', 'Reemplazando: nueva');
    const g = { k: 0, symbol: 'SPY', platform: '', lots: L, h: S.holdings[0] };
    const res = planImportAll([g], { replaceAll: true, [`inc_${L[0].i}`]: true });
    eq(res[0].removed, ['i1'], 'Se borra sólo la importada');
    eq(res[0].q, 4, 'Queda la manual (1) + la importada de nuevo (3)');
  });

  /* ---------------- Ajustes de saldo con motivo ---------------- */
  const G12 = 'Ajustes de saldo con motivo';
  caso(G12, 'Gasto/ingreso que olvidé: cuentan como propios', () => {
    fresh();
    const a = S.accounts[0];
    const g = balanceFixTx(a, -100, 'gasto').tx, i = balanceFixTx(a, 50, 'ingreso').tx;
    eq([g.type, nonFlow(g), txKind(g), i.type, nonFlow(i)], ['gasto', false, 'variable', 'ingreso', false], 'Propios');
  });
  caso(G12, 'Interés de la cuenta: va a rendimientos de inversión', () => {
    fresh();
    const t = balanceFixTx(S.accounts[0], 12, 'interes').tx;
    eq([t.type, t.category, isInvIncome(t), nonFlow(t)], ['ingreso', 'Intereses', true, true], 'Rendimiento');
  });
  caso(G12, 'Diferencia de cambio y corrección sin efecto: no cuentan en nada', () => {
    base();
    const before = JSON.stringify([spendPlan().budget, spendPlan().spent, monthStats('2026-11')]);
    for (const [d, r] of [[-200, 'fx'], [150, 'fx'], [-80, 'none'], [30, 'none']]) { const t = balanceFixTx(S.accounts[0], d, r).tx; t.date = '2026-11-14'; S.transactions.push(t); applyTx(t, 1); }
    eq(JSON.stringify([spendPlan().budget, spendPlan().spent, monthStats('2026-11')]), before, 'Presupuesto, gasto y ahorro iguales');
    eq(S.accounts[0].balance, 20000 - 200 + 150 - 80 + 30, 'El saldo sí cambia');
  });
  caso(G12, 'Cambiar el motivo de un ajuste guardado recalcula ahorro y presupuesto', () => {
    base();
    const t = balanceFixTx(S.accounts[0], -300, 'gasto').tx; t.date = '2026-11-14'; S.transactions.push(t); applyTx(t, 1);
    const conGasto = [monthStats('2026-11').expense, spendPlan().spent], saldo = S.accounts[0].balance;
    eq(setBalanceReason(t, 'fx'), null, 'Sin error');
    eq([t.balFix, t.adjust ?? null, t.category, nonFlow(t)], ['fx', null, 'Diferencia de cambio', true], 'Ahora es diferencia de cambio');
    eq([monthStats('2026-11').expense, spendPlan().spent], [conGasto[0] - usd(300), conGasto[1] - usd(300)], 'Ya no cuenta como gasto');
    eq(S.accounts[0].balance, saldo, 'El saldo no cambia');
    setBalanceReason(t, 'gasto');
    eq([monthStats('2026-11').expense, spendPlan().spent], conGasto, 'Vuelve a contar');
    eq(t.id && S.transactions.filter((x) => x.id === t.id).length, 1, 'Es el mismo movimiento');
  });
  caso(G12, 'Ajustes de antes (sin motivo) se toman como gasto/ingreso olvidado y se pueden cambiar', () => {
    fresh();
    const t = { id: 'old', type: 'ingreso', date: '2026-11-10', accountId: 'bs', amount: 40, category: 'Otros ingresos', note: 'Ajuste de saldo', adjust: true };
    S.transactions.push(t);
    eq([isBalanceFixTx(t), balReasonOf(t)], [true, 'ingreso'], 'Se reconoce');
    eq(setBalanceReason(t, 'interes'), null, 'A interés');
    eq([isInvIncome(t), t.category], [true, 'Intereses'], 'Ahora es rendimiento');
    yes(setBalanceReason(t, 'gasto'), 'Entró plata: "gasto" no corresponde');
  });
  caso(G12, 'Motivo que no corresponde con la diferencia: avisa', () => {
    fresh();
    yes(balanceFixTx(S.accounts[0], 100, 'gasto').error, 'Entró plata y elegiste gasto');
    yes(balanceFixTx(S.accounts[0], -100, 'ingreso').error, 'Salió plata y elegiste ingreso');
    yes(balanceFixTx(S.accounts[0], -100, 'interes').error, 'Interés que resta');
  });

  /* ---------------- Retención en dividendos ---------------- */
  const G13 = 'Retención en dividendos';
  caso(G13, 'Bruto − retención = neto, y a la cuenta entra el neto', () => {
    const h = btc();
    const r = addInvIncome(h, { kind: 'dividendo', cash: true, date: '2026-11-10', gross: 100, whPct: 15, accountId: 'us' });
    eq([r.trade.gross, r.trade.wh, r.trade.cash, r.trade.whPct], [100, 15, 85, 15], 'Bruto, retención, neto, %');
    eq(S.accounts.find((a) => a.id === 'us').balance, 85, 'Entró el neto');
    addInvIncome(h, { kind: 'dividendo', cash: true, date: '2026-11-11', gross: 40, whAmt: 4 });
    const inc = invIncomeIn(h, '2026-11');
    eq([inc.gross, inc.wh, inc.cash], [140, 19, 121], 'Informe: bruto, retención y neto del mes');
  });
  caso(G13, 'Retención mayor o igual al bruto: avisa', () => {
    const h = btc();
    yes(typeof addInvIncome(h, { kind: 'dividendo', cash: true, gross: 10, whAmt: 10 }) === 'string', 'Error');
  });
  caso(G13, 'Retención por defecto: la del activo o la de la plataforma', () => {
    const h = btc();
    eq(whDefault(h), null, 'Sin nada guardado');
    S.whPlatforms = { map: { exchange: 30 }, u: 'x' };
    eq(whDefault(h), 30, 'La de la plataforma');
    h.whPct = 15;
    eq(whDefault(h), 15, 'La del activo gana');
  });
  caso(G13, 'Dividendos de antes (sin bruto): bruto = neto, retención 0', () => {
    const h = btc();
    changeTrades(h, (l) => [...l, { id: 'old', date: '2026-11-05', side: 'dividendo', qty: 0, price: 0, fee: 0, usd: 7, cash: 7 }]);
    eq(invIncomeIn(h, '2026-11'), { units: 0, unitsUSD: 0, cash: 7, gross: 7, wh: 0, total: 7 }, 'Compatibilidad');
  });

  /* ---------------- Ganancia realizada ---------------- */
  const G14 = 'Ganancia realizada';
  caso(G14, 'Venta: (precio de venta − precio promedio) × cantidad − comisión', () => {
    const h = btc([
      { id: 'b1', date: '2026-10-01', side: 'compra', qty: 1, price: 100, fee: 0 },
      { id: 'b2', date: '2026-10-02', side: 'compra', qty: 1, price: 200, fee: 0 },
      { id: 's1', date: '2026-10-05', side: 'venta', qty: 1, price: 180, fee: 2 },
    ]);
    eq(h.trades.find((t) => t.id === 's1').realized, 28, 'Guardada en la venta');
    eq(realizedMap(h).get('s1'), 28, 'Calculada');
    eq([h.avgCost, h.quantity], [150, 1], 'El promedio y la cantidad no cambian por esto');
  });
  caso(G14, 'Ventas viejas sin el dato guardado: se calcula igual', () => {
    const h = btc([{ id: 'b1', date: '2026-10-01', side: 'compra', qty: 2, price: 100, fee: 0 }, { id: 's1', date: '2026-10-05', side: 'venta', qty: 1, price: 90, fee: 0 }]);
    delete h.trades.find((t) => t.id === 's1').realized;
    eq(realizedMap(h).get('s1'), -10, 'Pérdida realizada');
  });
  caso(G14, 'Con unidades recibidas sin costo, lo vendido lleva esa proporción con costo 0', () => {
    const h = btc([{ id: 'b1', date: '2026-10-01', side: 'compra', qty: 1, price: 100, fee: 0 }]);
    addInvIncome(h, { kind: 'interes', date: '2026-10-02', qty: 1 });
    changeTrades(h, (l) => [...l, { id: 's1', date: '2026-10-05', side: 'venta', qty: 1, price: 150, fee: 0 }]);
    eq(realizedMap(h).get('s1'), 150 - 50, 'Costo de lo vendido: la mitad comprada');
  });

  /* ---------------- Pausar un fijo ---------------- */
  const G15 = 'Pausar un fijo';
  // Gym de Bs 300 el día 12, pagado el 12 de noviembre. Viaje del 21/12 al 03/02, vuelve a pagar el 04/02
  function gym() {
    fresh();
    const r = rec({ type: 'gasto', name: 'Gym', amount: 300, category: 'Gimnasio / deporte', day: 12, startMonth: '2026-11' });
    tx({ type: 'gasto', date: '2026-11-12', amount: 300, category: 'Gimnasio / deporte', recurringId: r.id });
    return r;
  }
  const pausar = (r, from, to, resume) => {
    r.pause = { from, to, months: pauseMonths(r, from, to, resume), ...(resume ? { resume, prevDay: r.day } : {}) };
    if (resume) r.day = Number(resume.slice(8, 10));
  };
  caso(G15, 'Qué cobros quedan pausados', () => {
    const r = gym();
    eq(pauseMonths(r, '2026-12-12', '2027-02-03'), ['2026-12', '2027-01'], 'Hasta el 3/2 (el 12/2 se cobra)');
    eq(pauseMonths(r, '2026-12-12', '2027-02-03', '2027-02-04'), ['2026-12', '2027-01'], 'Volviendo el 4/2');
    eq(pauseMonths(r, '2026-12-13', '2027-02-03'), ['2027-01'], 'Si empieza después del 12/12, diciembre se cobra');
    setNow('2026-12-01T12:00:00');
    eq(nextChargeDate(r), '2026-12-12', 'Próximo cobro propuesto');
  });
  caso(G15, 'Pausado: no se separa de lo que podés gastar y queda como "liberado"', () => {
    setNow('2026-12-01T12:00:00');
    const r = gym();
    const antes = spendPlan();
    pausar(r, '2026-12-12', '2027-02-03', '2027-02-04');
    const p = spendPlan();
    eq(p.fixed, antes.fixed - usd(300), 'Fijos sin el gym');
    eq(p.pausedFree, usd(300), 'Liberado por la pausa');
    eq(p.budget, antes.budget + usd(300), 'Hoy podés gastar sube');
  });
  caso(G15, 'Pagos y registro automático respetan la pausa y el día nuevo', () => {
    const r = gym();
    pausar(r, '2026-12-12', '2027-02-03', '2027-02-04');
    eq(payablesFor('2026-12').some((x) => x.name === 'Gym'), false, 'Diciembre: no figura');
    eq(payablesFor('2027-01').some((x) => x.name === 'Gym'), false, 'Enero: no figura');
    eq(payablesFor('2027-02').find((x) => x.name === 'Gym')?.due, '2027-02-04', 'Febrero: el 4');
    setNow('2027-01-20T12:00:00');
    processRecurring();
    eq(S.transactions.filter((t) => t.recurringId === r.id).length, 1, 'No se registró solo en diciembre ni enero');
    setNow('2027-02-05T12:00:00');
    processRecurring();
    eq(S.transactions.filter((t) => t.recurringId === r.id).map((t) => t.date).sort(), ['2026-11-12', '2027-02-04'], 'Vuelve el 4/2');
  });
  caso(G15, '"Cobrar igual" un mes pausado', () => {
    setNow('2026-12-01T12:00:00');
    const r = gym();
    pausar(r, '2026-12-12', '2027-02-03');
    unpauseMonth(r, '2026-12');
    eq(r.pause.months, ['2027-01'], 'Sólo enero sigue pausado');
    eq(spendPlan().pausedFree, 0, 'Diciembre se separa otra vez');
  });
  caso(G15, 'Un fijo semanal pausado saltea esas semanas', () => {
    setNow('2026-12-01T12:00:00');
    fresh();
    // Jueves de diciembre 2026: 3, 10, 17, 24 y 31
    const r = rec({ type: 'gasto', name: 'Clase', amount: 50, category: 'Otros gastos', freq: 'semanal', weekday: 4, startDate: '2026-01-01', day: null });
    eq(spendPlan().fixed, usd(250), 'Sin pausa: 5 jueves');
    r.pause = { from: '2026-12-01', to: '2026-12-15' };
    eq(spendPlan().fixed, usd(150), 'Pausado el 3 y el 10');
  });
  // Pausa sin fecha de vuelta
  const pausarSinFecha = (r, from, asked = '2026-12-01') => { r.pause = { from, to: OPEN_END, open: true, asked }; };
  caso(G15, 'Sin fecha de vuelta: no se cobra ningún mes hasta retomarla', () => {
    setNow('2026-12-01T12:00:00');
    const r = gym();
    const antes = spendPlan();
    pausarSinFecha(r, '2026-12-12');
    eq([pausedAt(r, '2026-11'), pausedAt(r, '2026-12'), pausedAt(r, '2027-06'), pausedAt(r, '2030-01')], [false, true, true, true], 'Noviembre se pagó; desde diciembre, pausado');
    eq(spendPlan().pausedFree, usd(300), 'Liberado por la pausa');
    eq(spendPlan().budget, antes.budget + usd(300), 'Hoy podés gastar sube');
    eq(pauseText(r).includes('sin fecha de vuelta'), true, 'Se muestra como pausada sin fecha');
    setNow('2027-03-20T12:00:00');
    processRecurring();
    eq(S.transactions.filter((t) => t.recurringId === r.id).length, 1, 'No se registró solo en ningún mes');
  });
  caso(G15, 'Sin fecha: retomarla no cobra los meses pausados', () => {
    setNow('2026-12-01T12:00:00');
    const r = gym();
    pausarSinFecha(r, '2026-12-12');
    setNow('2027-03-05T12:00:00');
    endOpenPause(r);
    eq([r.pause.open, r.pause.to, r.pause.months], [undefined, '2027-03-04', ['2026-12', '2027-01', '2027-02']], 'La pausa termina ayer');
    eq(pausedAt(r, '2027-03'), false, 'Marzo se cobra');
    processRecurring();
    setNow('2027-03-13T12:00:00');
    processRecurring();
    eq(S.transactions.filter((t) => t.recurringId === r.id).map((t) => t.date).sort(), ['2026-11-12', '2027-03-12'], 'Sólo se registra el 12/3');
  });
  caso(G15, 'Sin fecha: "Cobrar igual", cancelar y el aviso cada 2 meses', () => {
    setNow('2026-12-01T12:00:00');
    const r = gym();
    pausarSinFecha(r, '2026-12-12');
    unpauseMonth(r, '2027-01');
    eq([pausedAt(r, '2026-12'), pausedAt(r, '2027-01'), pausedAt(r, '2027-02')], [true, false, true], 'Enero se cobra igual');
    eq(pauseAskDue(r), false, 'Recién pausada: sin aviso');
    setNow('2027-01-29T12:00:00');
    eq(pauseAskDue(r), false, 'A los 59 días: todavía no');
    setNow('2027-01-30T12:00:00');
    eq(pauseAskDue(r), true, 'A los 60 días: pregunta');
    r.pause.asked = todayISO();
    eq(pauseAskDue(r), false, '"Sigue pausada": vuelve a preguntar en 2 meses');
    setNow('2027-02-20T12:00:00');
    ACTIONS.pauseCancel(r.id);
    eq([repeats(r), r.pause.months], [false, ['2026-12', '2027-02']], 'Cancelada: ya no se repite y los meses pausados quedan sin cobrar');
  });
  caso(G15, 'Opcional u obligatorio: por categoría, y se puede cambiar', () => {
    setNow('2026-12-01T12:00:00');
    const r = gym();
    const alq = rec({ type: 'gasto', name: 'Alquiler', amount: 3000, category: 'Vivienda / alquiler', day: 10 });
    eq([isOptional(r), isOptional(alq)], [true, false], 'Por categoría');
    r.optional = false;
    eq(isOptional(r), false, 'Cambiado a mano');
    r.optional = true;
    const f = spendPlan().items.fixed;
    eq([f.find((x) => x.rid === r.id)?.opt, f.find((x) => x.rid === alq.id)?.opt], [true, false], 'Separados en "¿Cómo se calcula?"');
  });

  /* ---------------- Seguro o cargo mensual de una cuenta ---------------- */
  const G17 = 'Seguro de la tarjeta';
  // Tarjeta de débito con seguro de Bs 25 el día 5, desde diciembre
  function debito(saldo, extra = {}) {
    fresh();
    const a = acc('td', 'Tarjeta débito', 'BOB', saldo, 'debito');
    a.fee = { name: 'Seguro de la tarjeta', amount: 25, day: 5, from: '2026-12', skip: [], ...extra };
    S.accounts.push(a);
    return a;
  }
  caso(G17, 'Con saldo: se debita en su día', () => {
    setNow('2026-12-05T12:00:00');
    const a = debito(100);
    eq(processAccountFees().length, 1, 'Un débito');
    const t = feeTxOf(a, '2026-12');
    eq([t.amount, t.date, t.category, t.forMonth ?? null], [25, '2026-12-05', 'Servicios', null], 'Movimiento');
    eq(a.balance, 75, 'Saldo');
    eq(processAccountFees().length, 0, 'No se debita dos veces');
  });
  caso(G17, 'Sin saldo: no se debita y la tarjeta nunca queda en negativo', () => {
    setNow('2026-12-06T12:00:00');
    const a = debito(10);
    eq(processAccountFees().length, 0, 'Nada debitado');
    eq(a.balance, 10, 'Saldo intacto');
    eq(feePending(a), ['2026-12'], 'Queda pendiente');
  });
  caso(G17, 'Cuando vuelve a haber saldo, se debita lo pendiente (del mes más viejo)', () => {
    setNow('2027-01-10T12:00:00');
    const a = debito(30, { from: '2026-12' });
    tx({ type: 'ingreso', date: '2027-01-08', accountId: 'td', amount: 25, category: 'Otros ingresos' }); // (el 5 de diciembre tenía Bs 5)
    eq(feePending(a), ['2026-12', '2027-01'], 'Dos meses pendientes');
    processAccountFees();
    eq(a.balance, 5, 'Alcanzó para uno');
    eq([feeTxOf(a, '2026-12')?.forMonth, feeTxOf(a, '2027-01') ?? null], ['2026-12', null], 'Se debitó diciembre (cuenta para diciembre); enero sigue pendiente');
    a.balance += 100;
    processAccountFees();
    eq(a.balance, 80, 'Y después enero');
  });
  caso(G17, 'El débito queda después del ingreso que lo hizo posible (el saldo nunca se ve negativo)', () => {
    setNow('2026-12-06T12:00:00');
    const a = debito(10);
    const t = tx({ type: 'ingreso', date: '2026-12-06', time: '12:00', created: new Date().toISOString(), accountId: 'td', amount: 100, category: 'Otros ingresos' });
    applyTx(t, 1);
    processAccountFees();
    const rb = runningBalances('td'), f = feeTxOf(a, '2026-12');
    eq([rb.map.get(t.id), rb.map.get(f.id)], [110, 85], 'Primero entra, después se debita');
  });
  caso(G17, 'Saldo mínimo para debitar', () => {
    setNow('2026-12-05T12:00:00');
    const a = debito(80, { minBal: 100 });
    eq(processAccountFees().length, 0, 'Con 80 no alcanza el mínimo de 100');
    a.balance = 100;
    eq(processAccountFees().length, 1, 'Con 100 sí');
  });
  caso(G17, 'Tarjeta de crédito: suma a la deuda en su día', () => {
    setNow('2026-12-05T12:00:00');
    fresh();
    const c = acc('tc', 'Tarjeta crédito', 'BOB', 0, 'credito');
    c.fee = { name: 'Seguro', amount: 30, day: 5, from: '2026-12', skip: [] };
    S.accounts.push(c);
    processAccountFees();
    eq(c.balance, 30, 'Deuda');
  });
  caso(G17, 'Se separa de "Hoy podés gastar" (y no es gasto del día a día)', () => {
    setNow('2026-12-02T12:00:00');
    const a = debito(100);
    const p = spendPlan();
    eq(p.fees, usd(25), 'Cargos de tus cuentas');
    eq(p.reserved, usd(25), 'Separado (todavía no se debitó)');
    setNow('2026-12-05T12:00:00');
    processAccountFees();
    const t = feeTxOf(a, '2026-12');
    eq([isVariable(t), txKind(t), spendPlan().spent, spendPlan().fees], [false, 'fijo', 0, usd(25)], 'Debitado: no es variable y sigue contado una sola vez');
  });
  caso(G17, 'Pendiente de un mes anterior: sigue separado y en Pagos', () => {
    setNow('2027-01-03T12:00:00');
    const a = debito(0);
    eq(spendPlan().items.fees.map((x) => [x.state, !!x.noFunds]), [['late', true], ['pend', false]], 'Diciembre pendiente y enero por venir');
    eq(payablesFor('2027-01').filter((x) => x.kind === 'Cargo de cuenta').map((x) => x.state), ['late', 'pend'], 'En Pagos');
    yes(a, '');
  });
  caso(G17, 'Si borrás el débito, ese mes no se vuelve a debitar solo', () => {
    setNow('2026-12-05T12:00:00');
    const a = debito(100);
    processAccountFees();
    const t = feeTxOf(a, '2026-12');
    applyTx(t, -1); S.transactions = S.transactions.filter((x) => x !== t); a.fee.skip.push('2026-12');
    eq(processAccountFees().length, 0, 'No se recrea');
  });

  /* ---------------- Modo viaje ---------------- */
  const G18 = 'Modo viaje';
  function viaje(extra = {}) {
    base();
    const tr = { id: 'v1', name: 'Vacaciones', from: '2026-12-21', to: '2027-02-03', budget: 7000, currency: 'BOB', separate: true, ...extra };
    S.trips = [tr];
    return tr;
  }
  caso(G18, 'Los gastos dentro de las fechas son del viaje (sin marcarlos)', () => {
    const tr = viaje();
    const a = tx({ type: 'gasto', date: '2026-12-22', amount: 300, category: 'Comida y salidas' });
    const b = tx({ type: 'gasto', date: '2026-12-20', amount: 50, category: 'Comida y salidas' });
    const f = tx({ type: 'gasto', date: '2026-12-22', amount: 3000, category: 'Vivienda / alquiler', recurringId: 'r2' });
    eq([tripOf(a)?.id, tripOf(b), tripOf(f)], ['v1', null, null], 'Por fecha; los fijos no');
    a.trip = false;
    eq(tripOf(a), null, 'Sacado a mano');
    yes(tr, '');
  });
  caso(G18, 'No cuenta en "Hoy podés gastar" y tiene su propio "por día"', () => {
    setNow('2026-12-23T12:00:00');
    const tr = viaje();
    tx({ type: 'gasto', date: '2026-12-22', amount: 300, category: 'Comida y salidas' });
    tx({ type: 'gasto', date: '2026-12-23', amount: 100, category: 'Transporte' });
    eq(spendPlan().spent, 0, 'Fuera de Hoy podés gastar');
    const s = tripStats(tr);
    eq([s.days, s.dayN, s.left], [45, 3, 43], 'Días');
    eq(s.usd, usd(400), 'Gastado');
    eq(s.perDay, (usd(7000) - usd(300)) / 43, 'Por día (sin contar lo de hoy)');
    eq(s.todayLeft, (usd(7000) - usd(300)) / 43 - usd(100), 'Hoy podés gastar en el viaje');
    eq(monthStats('2026-12').expense, usd(400), 'Igual es gasto tuyo (baja el ahorro)');
  });
  caso(G18, 'Sin "separado", sí cuenta en "Hoy podés gastar"', () => {
    setNow('2026-12-23T12:00:00');
    viaje({ separate: false });
    tx({ type: 'gasto', date: '2026-12-22', amount: 300, category: 'Comida y salidas' });
    eq(spendPlan().spent, usd(300), 'Cuenta');
  });

  /* ---------------- Reglas de categorías ---------------- */
  const G19 = 'Reglas de categorías';
  caso(G19, 'Una regla elige la categoría por una palabra del detalle', () => {
    fresh();
    S.catRules = { list: [{ id: 'x', text: 'pádel', type: 'gasto', category: 'Ocio' }], u: 'x' };
    eq(ruleCategory('gasto', 'Torneo de Pádel')?.category, 'Ocio', 'Con tilde y mayúsculas');
    eq(ruleCategory('gasto', 'padelería')?.category ?? null, null, 'Palabra entera, no parte');
    eq(ruleCategory('ingreso', 'pádel') ?? null, null, 'Sólo para su tipo');
  });
  caso(G19, 'Aprende de cómo registrás (2 veces o más, 70% igual)', () => {
    fresh();
    tx({ type: 'gasto', date: '2026-11-01', amount: 14, category: 'Comida y salidas', note: 'Salteña' });
    eq(ruleCategory('gasto', 'salteña') ?? null, null, 'Con una sola vez no alcanza');
    tx({ type: 'gasto', date: '2026-11-02', amount: 14, category: 'Comida y salidas', note: 'salteña 2' });
    eq(ruleCategory('gasto', 'Salteña')?.category, 'Comida y salidas', 'Aprendida');
    tx({ type: 'gasto', date: '2026-11-03', amount: 14, category: 'Compras', note: 'Salteña' });
    tx({ type: 'gasto', date: '2026-11-04', amount: 14, category: 'Compras', note: 'Salteña' });
    eq(ruleCategory('gasto', 'Salteña') ?? null, null, 'Mitad y mitad: no sugiere');
  });

  /* ---------------- Deshacer y saldo en todas las cuentas ---------------- */
  const G20 = 'Deshacer y saldo por cuenta';
  caso(G20, 'Deshacer saca lo agregado, también el seguro que se haya debitado', () => {
    setNow('2026-12-06T12:00:00');
    const a = debito(10);
    const before = new Set(S.transactions.map((x) => x.id));
    const t = tx({ type: 'ingreso', date: '2026-12-06', time: '12:00', created: new Date().toISOString(), accountId: 'td', amount: 100, category: 'Otros ingresos' });
    applyTx(t, 1);
    processAccountFees();
    eq(a.balance, 85, 'Entró y se debitó el seguro');
    undoToast('ok', before);
    document.querySelector('.toast-btn')?.click();
    eq([a.balance, S.transactions.length], [10, 0], 'Todo como estaba');
    eq(feePending(a), ['2026-12'], 'El seguro vuelve a quedar pendiente');
  });
  caso(G20, 'Con todas las cuentas, cada movimiento tiene el saldo de su cuenta', () => {
    fresh();
    S.accounts[0].balance = 900; S.accounts[1].balance = 600;
    const a = tx({ type: 'gasto', date: '2026-11-10', accountId: 'bs', amount: 100, category: 'Ocio' });
    const b = tx({ type: 'gasto', date: '2026-11-11', accountId: 'ef', amount: 20, category: 'Ocio' });
    eq([runningBalances(a.accountId).map.get(a.id), runningBalances(b.accountId).map.get(b.id)], [900, 600], 'Saldo de cada una');
  });

  /* ---------------- Saldo después de cada movimiento ---------------- */
  const G16 = 'Saldo después de cada movimiento';
  caso(G16, 'Como en el extracto del banco: del saldo de hoy hacia atrás', () => {
    fresh();
    S.accounts[0].balance = 1193.42;
    const m1 = tx({ type: 'ingreso', date: '2026-11-27', time: '15:10', amount: 50, category: 'Otros ingresos' });
    const m2 = tx({ type: 'gasto', date: '2026-11-30', time: '14:08', amount: 350, category: 'Ocio' });
    const m3 = tx({ type: 'gasto', date: '2026-12-01', time: '09:00', amount: 600, category: 'Eventos y fiestas' });
    const m4 = tx({ type: 'ingreso', date: '2026-12-01', time: '09:09', amount: 1000, category: 'Otros ingresos' });
    S.balanceLog = [{ id: 'l1', accountId: 'bs', date: '2026-11-30', delta: 1.17, currency: 'BOB' }]; // interés neto sin movimiento
    const rb = runningBalances('bs');
    eq([m4, m3, m2, m1].map((t) => rb.map.get(t.id)), [1193.42, 193.42, 792.25, 1142.25], 'Saldo después de cada uno');
    eq(rb.logs[0].after, 793.42, 'La corrección sin movimiento cierra el día');
  });
  caso(G16, 'Transferencias: cada cuenta con su efecto', () => {
    fresh();
    S.accounts[0].balance = 900; S.accounts[1].balance = 600;
    const t = tx({ type: 'transferencia', date: '2026-11-10', accountId: 'bs', toAccountId: 'ef', amount: 100 });
    eq([runningBalances('bs').map.get(t.id), runningBalances('ef').map.get(t.id)], [900, 600], 'Después de la transferencia');
    const g = tx({ type: 'gasto', date: '2026-11-11', accountId: 'ef', amount: 20, category: 'Ocio' });
    eq([runningBalances('ef').map.get(t.id), runningBalances('ef').map.get(g.id)], [620, 600], 'Efectivo: 620 y después 600');
  });

  /* ---------------- Aviso de respaldo ---------------- */
  const G7 = 'Aviso de respaldo';
  // Simula el estado de la sincronización en este teléfono y lo deja como estaba
  function conSync({ on, status = 'ok', error = '', lastSync = null, lost = false }, fn) {
    const prev = { mem: cloudMem, st: CloudSync.status, er: CloudSync.error, ls: CloudSync.lastSync, lost: cloudLost };
    cloudMem = on ? { token: 'prueba', pass: 'prueba', gistId: 'g1', base: '' } : null;
    Object.assign(CloudSync, { status, error, lastSync });
    cloudLost = lost;
    try { return fn(); } finally { cloudMem = prev.mem; Object.assign(CloudSync, { status: prev.st, error: prev.er, lastSync: prev.ls }); cloudLost = prev.lost; }
  }
  caso(G7, 'Sin sincronización: avisa que los datos están sólo en este teléfono', () => {
    base();
    conSync({ on: false }, () => {
      const h = backupWarnHTML();
      yes(h.includes('sólo en este teléfono'), 'Muestra el aviso');
      yes(h.includes('Todavía no hiciste ninguna copia'), 'Dice que no hay copias');
    });
  });
  caso(G7, '"Más tarde" lo esconde 7 días', () => {
    base();
    localStorage.setItem(BACKUP_SNOOZE_KEY, String(Date.now() + 7 * 864e5));
    try { conSync({ on: false }, () => eq(backupWarnHTML(), '', 'Escondido')); }
    finally { localStorage.removeItem(BACKUP_SNOOZE_KEY); }
  });
  caso(G7, 'Sin datos cargados (app recién instalada) no molesta', () => {
    fresh();
    for (const a of S.accounts) a.balance = 0;
    conSync({ on: false }, () => eq(backupWarnHTML(), '', 'Sin aviso'));
  });
  caso(G7, 'Sincronización al día: sin aviso', () => {
    base();
    conSync({ on: true, lastSync: '2026-11-15T09:00:00' }, () => eq(backupWarnHTML(), '', 'Sin aviso'));
  });
  caso(G7, 'Hace 5 días que no se sincroniza: avisa', () => {
    base();
    conSync({ on: true, lastSync: '2026-11-10T09:00:00' }, () => yes(backupWarnHTML().includes('Hace 5 días'), 'Aviso de días sin respaldo'));
  });
  caso(G7, 'Token vencido: avisa enseguida; sin internet, no', () => {
    base();
    conSync({ on: true, status: 'error', error: 'El token de GitHub no es válido o venció.', lastSync: '2026-11-15T09:00:00' },
      () => yes(backupWarnHTML().includes('no está funcionando'), 'Aviso de error'));
    conSync({ on: true, status: 'error', error: 'Failed to fetch', lastSync: '2026-11-15T09:00:00' },
      () => eq(backupWarnHTML(), '', 'Sin internet (y respaldado hoy): sin aviso'));
  });
  caso(G7, 'Si la sincronización se desactivó sola, pide activarla de nuevo', () => {
    base();
    conSync({ on: false, lost: true }, () => yes(backupWarnHTML().includes('se desactivó'), 'Aviso de reactivar'));
  });

  /* ---------------- Fondo de emergencia: una sola meta, en Bs ---------------- */
  const G21 = 'Meta del fondo de emergencia';
  caso(G21, 'Una meta guardada antes (sin moneda) sigue siendo en dólares', () => {
    fresh();
    planOf().emergencyGoal = 500;
    eq(emergencyGoalUSD(), 500, 'US$ 500');
    eq(emergencyGoalLocal(), 5000, 'Se muestra como Bs 5.000');
    eq(emergencyFund().goal, 500, 'El cálculo no cambia');
  });
  caso(G21, 'Al cambiarla se guarda en Bs', () => {
    fresh();
    planOf().emergencyGoal = 500;
    setEmergencyGoal(7000);
    eq([planOf().emergencyGoal, planOf().emergencyCur], [7000, 'BOB'], 'Bs 7.000');
    eq(emergencyFund().goal, 700, 'En dólares para los cálculos');
    setEmergencyGoal(0);
    eq([planOf().emergencyGoal, planOf().emergencyCur, emergencyGoalUSD()], [null, undefined, 0], 'Quitada');
  });
  caso(G21, 'Una meta de Metas con ese nombre se detecta como repetida', () => {
    fresh();
    S.goals = [{ id: 'g1', name: 'Fondo de Emergencia', target: 2000, currency: 'USD' }, { id: 'g2', name: 'Viaje', target: 900, currency: 'BOB' }];
    eq(emergencyDupes().map((g) => g.id), ['g1'], 'Sólo la del fondo');
    eq(toLocalAmount(2000, 'USD'), 20000, 'En Bs: 20.000');
    ACTIONS.emergNotDupe('g1');
    eq(emergencyDupes().length, 0, '"Es otra cosa": no vuelve a preguntar');
    eq(S.goals.length, 2, 'No se borra nada');
  });

  /* ---------------- Comisión al cambiar moneda entre cuentas ---------------- */
  const G22 = 'Comisión en transferencias con cambio';
  caso(G22, 'Sin comisión: lo que llega es igual que antes', () => {
    fresh();
    eq(fxGotNet('BOB', 'USDT', 1000, 10), 100, '1000 Bs a 10 = 100 USDT');
    eq(round2(fxRateNet('BOB', 'USDT', 1000, 100)), 10, 'Tipo de cambio desde lo que llegó');
  });
  caso(G22, 'Comisión en USDT: se descuenta de lo que llega', () => {
    fresh();
    eq(fxGotNet('BOB', 'USDT', 1000, 10, 1, 'USDT'), 99, 'Llegan 99');
    eq(round2(fxRateNet('BOB', 'USDT', 1000, 99, 1, 'USDT')), 10, 'El tipo de cambio del anuncio sigue siendo 10');
  });
  caso(G22, 'Comisión en Bs: se cambia lo que queda', () => {
    fresh();
    eq(fxGotNet('BOB', 'USDT', 1000, 10, 10, 'BOB'), 99, '990 Bs a 10 = 99');
    eq(fxGotNet('USDT', 'BOB', 100, 10, 1, 'USDT'), 990, 'Venta: 99 USDT a 10 = 990 Bs');
  });
  caso(G22, 'La comisión se suma en Dólar y no cambia los saldos', () => {
    fresh();
    S.accounts.push({ id: 'ut', name: 'Binance', type: 'billetera', currency: 'USDT', balance: 0 });
    const tx = { id: 't1', type: 'transferencia', date: '2026-11-10', accountId: S.accounts[0].id, toAccountId: 'ut', amount: 1000, toAmount: 99, fxRate: 10, fee: 1, feeCur: 'USDT' };
    S.transactions.push(tx);
    const d = dollarDeals().find((x) => x.side === 'compra');
    eq([d.local, d.usd, round2(d.fee)], [1000, 99, 1], 'Compra con comisión de 1 USDT');
    tx.fee = 10; tx.feeCur = 'BOB';
    eq(round2(dollarDeals()[0].fee), 0.99, 'Comisión en Bs pasada a dólares al cambio real');
  });

  /* ---------------- Seguro de una cuenta: como un fijo ---------------- */
  const G23 = 'Seguro de la cuenta como fijo';
  // Banco con seguro de Bs 25 el día 5, desde noviembre (hoy es 15 de noviembre)
  const conSeguro = (saldo) => { fresh(); const a = S.accounts[0]; a.balance = saldo; a.fee = { name: 'Seguro de la tarjeta', amount: 25, day: 5, from: '2026-11', skip: [] }; return a; };
  const movS = (id, date, type, amount) => { const t = { id, created: `${date}T10:00:00Z`, type, date, time: '10:00', accountId: 'bs', amount, category: 'Otros gastos', note: id }; S.transactions.push(t); return t; };
  caso(G23, 'Débito tardío con saldo ese día: lleva la fecha del día de débito', () => {
    conSeguro(300);
    processAccountFees();
    const t = S.transactions.find((x) => x.feeMonth === '2026-11');
    eq([t.date, t.forMonth ?? null, S.accounts[0].balance], ['2026-11-05', null, 275], 'El 5 de noviembre, sin "factura de"');
  });
  caso(G23, 'Sin saldo el día de débito: queda con la fecha en que se pudo debitar', () => {
    const a = conSeguro(510);
    movS('sueldo', '2026-11-10', 'ingreso', 500); // el 5 tenía Bs 10
    processAccountFees();
    eq(S.transactions.find((x) => x.feeMonth === '2026-11').date, '2026-11-15', 'Hoy');
    eq(a.balance, 485, 'Saldo');
  });
  caso(G23, 'Si después del día de débito el saldo bajó del mínimo, tampoco se pone esa fecha', () => {
    conSeguro(300);
    movS('compra', '2026-11-06', 'gasto', 290); movS('cobro', '2026-11-08', 'ingreso', 280); // el 6 quedó en Bs 20
    processAccountFees();
    eq(S.transactions.find((x) => x.feeMonth === '2026-11').date, '2026-11-15', 'Hoy (si no, el 6 quedaba en negativo)');
  });
  caso(G23, 'Suma al total del mes en Fijos: debitado o por debitar', () => {
    conSeguro(300);
    eq([round2(fixMonthStats('2026-11').missUSD), fixMonthStats('2026-11').missN], [2.5, 1], 'Antes de debitarse: falta Bs 25');
    processAccountFees();
    const st = fixMonthStats('2026-11');
    eq([round2(st.out), st.nOut, st.missUSD], [2.5, 1, 0], 'Después: pagado Bs 25');
    eq(fixMonthStats('2026-12').missUSD, 2.5, 'Diciembre: vas a necesitar Bs 25');
  });
  caso(G23, 'Un fijo con el mismo cargo se detecta como repetido', () => {
    conSeguro(300);
    S.recurring = [{ id: 'r1', type: 'gasto', name: 'Seguro tarjeta', amount: 26, currency: 'BOB', accountId: 'bs', category: 'Servicios', day: 5 },
      { id: 'r2', type: 'gasto', name: 'Alquiler', amount: 25, currency: 'BOB', accountId: 'bs', category: 'Vivienda', day: 1 },
      { id: 'r3', type: 'gasto', name: 'Seguro del auto', amount: 400, currency: 'BOB', accountId: 'bs', category: 'Transporte', day: 1 }];
    eq(feeDupes().map((x) => x.r.id), ['r1'], 'Sólo el de nombre y monto parecidos');
    ACTIONS.feeDupeNot('r1|bs');
    eq(feeDupes().length, 0, '"Son distintos": no vuelve a avisar');
    eq(S.recurring.length, 3, 'No se borra nada');
  });

  // Corre todos los casos con "hoy" fijo y devuelve el resultado de cada uno
  window.__correrCasos = async function () {
    const out = [];
    for (const c of casos) {
      setNow(HOY);
      try { c.fn(); out.push({ grupo: c.grupo, nombre: c.nombre, ok: true }); }
      catch (e) { out.push({ grupo: c.grupo, nombre: c.nombre, ok: false, error: e.message || String(e) }); }
      finally { realNow(); }
    }
    return out;
  };
})();
