const test = require('node:test');
const assert = require('node:assert/strict');
const invoice = require('../lib/invoice');
const pricing = require('../lib/pricing');

function item(hsn, price, qty, gstRate) {
  // Checkout lines carry HSN, with no numeric GST rate override.
  return { hsn, price, qty, gstRate };
}

function figures({ subtotal, discount, tax, cgst, sgst, total }) {
  return { subtotal, discount, tax, cgst, sgst, total };
}

function compare(order, expectedInvoice, expectedCheckout) {
  const printed = invoice.computeInvoiceFigures(order);
  const billed = pricing.computeTotals(order.items, order.coupon);

  assert.deepEqual({
    ...figures(printed),
    lines: printed.rows.map(({ hsn, gstPercent, lineTax }) => [hsn, gstPercent, lineTax])
  }, expectedInvoice);
  assert.deepEqual({
    ...figures(billed),
    lines: billed.lines.map(({ hsn, gstPercent, tax }) => [hsn, gstPercent, tax])
  }, expectedCheckout);
}

test('CURRENT BEHAVIOUR: #1001 invoice uses the 5% and 12% HSN slabs', () => {
  const expected = {
    subtotal: 590, discount: 0, tax: 47.70, cgst: 23.85, sgst: 23.85, total: 637.70,
    lines: [['0713', 5, 16.50], ['0405', 12, 31.20]]
  };
  compare({
    items: [item('0713', 165, 2), item('0405', 260, 1)],
    coupon: ''
  }, expected, expected);
});

test('CURRENT BEHAVIOUR: #1002 invoice applies SAVE10 before tax', () => {
  const expected = {
    subtotal: 1020, discount: 102, tax: 45.90, cgst: 22.95, sgst: 22.95, total: 963.90,
    lines: [['1006', 5, 28.80], ['1512', 5, 17.10]]
  };
  compare({
    items: [item('1006', 640, 1), item('1512', 190, 2)],
    coupon: 'SAVE10'
  }, expected, expected);
});

test('CURRENT BEHAVIOUR: #1004 invoice applies the SAVE10 cap', () => {
  const expected = {
    subtotal: 2240, discount: 150, tax: 104.50, cgst: 52.25, sgst: 52.25, total: 2194.50,
    lines: [['1508', 5, 104.50]]
  };
  compare({
    items: [item('1508', 1120, 2)],
    coupon: 'SAVE10'
  }, expected, expected);
});

test('CURRENT BEHAVIOUR: #1008 invoice matches checkout at 18% without a coupon', () => {
  const expected = {
    subtotal: 500, discount: 0, tax: 90, cgst: 45, sgst: 45, total: 590,
    lines: [['0902', 18, 25.20], ['2106', 18, 64.80]]
  };
  compare({
    items: [item('0902', 140, 1), item('2106', 180, 2)],
    coupon: ''
  }, expected, expected);
});

test('invoice matches checkout for mixed HSN slabs and a capped pre-tax coupon', () => {
  const order = {
    id: 2001,
    items: [item('1006', 640, 1), item('0405', 400, 4)],
    coupon: 'SAVE10',
    total: 2299
  };
  const expected = {
    subtotal: 2240, discount: 150, tax: 209, cgst: 104.50, sgst: 104.50, total: 2299,
    lines: [['1006', 5, 29.86], ['0405', 12, 179.14]]
  };

  compare(order, expected, expected);

  const html = invoice.render(order);
  assert.match(html, /<td class="r">5%<\/td><td class="r">₹29\.86<\/td>/);
  assert.match(html, /<td class="r">12%<\/td><td class="r">₹179\.14<\/td>/);
  assert.match(html, /Coupon Discount \(SAVE10\)<\/td><td[^>]*>-₹150\.00<\/td>/);
  assert.match(html, /Invoice Total<\/td><td class="r">₹2299\.00<\/td>/);
  assert.doesNotMatch(html, /Accountant Reconciliation Notice/);

  // The same items were previously billed under a different coupon cap.
  const historical = { ...order, subtotal: 2240, discount: 100, tax: 214, total: 2354 };
  assert.deepEqual(figures(invoice.computeInvoiceFigures(historical)), {
    subtotal: 2240, discount: 100, tax: 214, cgst: 107, sgst: 107, total: 2354
  });
  const historicalHtml = invoice.render(historical);
  assert.match(historicalHtml, /Invoice Total<\/td><td class="r">₹2354\.00<\/td>/);
  assert.match(historicalHtml, /Recalculated line GST \(₹209\.00\) differs from billed GST \(₹214\.00\)/);
});
