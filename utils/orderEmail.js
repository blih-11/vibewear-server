import Order from '../models/Order.js';
import { sendStoreEmail } from './sendEmail.js';
import { layout, button, sectionTitle, esc } from './emailLayout.js';

// Emails the STORE about every confirmed order (how it is sent: utils/sendEmail.js).

const money = (n) => `GHS ${Number(n || 0).toFixed(2)}`;

// Product photos need a full web address to show inside an email.
const imageUrl = (src) => !src ? null : /^https?:\/\//i.test(src) ? src
  : encodeURI(`${process.env.SITE_URL || 'https://vibewear.online'}/${src.replace(/^\//, '')}`);

function orderHtml(order, { paid, address, shortage, unpaid }) {
  const c = order.customer || {};
  const name = `${c.firstName || ''} ${c.lastName || ''}`.trim();

  const items = (order.items || []).map(i => {
    const src = imageUrl(i.image);
    const details = [i.size && `Size ${i.size}`, i.color, `Qty ${i.quantity}`].filter(Boolean).join(' &middot; ');
    return `<tr>
      <td width="76" style="padding:12px 0;border-bottom:1px solid #eeeeee;" valign="top">${src ? `<img src="${esc(src)}" width="64" height="64" alt="" style="display:block;border-radius:8px;background:#f4f4f4;object-fit:cover;">` : ''}</td>
      <td style="padding:12px 8px;border-bottom:1px solid #eeeeee;" valign="top"><strong>${esc(i.name)}</strong><br><span style="color:#777777;font-size:12px;">${details}</span></td>
      <td align="right" style="padding:12px 0;border-bottom:1px solid #eeeeee;white-space:nowrap;" valign="top">${money(i.price * i.quantity)}</td>
    </tr>`;
  }).join('');

  const row = (label, value, big) => `<tr><td style="padding:3px 0;${big ? 'font-size:18px;font-weight:800;padding-top:10px;' : 'color:#666666;'}">${label}</td><td align="right" style="padding:3px 0;${big ? 'font-size:18px;font-weight:800;padding-top:10px;' : ''}">${value}</td></tr>`;

  return layout({
    preview: `${name} - ${money(order.total)}`,
    heading: unpaid ? `Unpaid order ${order.orderNumber}` : `New order ${order.orderNumber}`,
    subheading: unpaid ? 'Do not deliver: this order has not been paid.' : paid,
    body: `
      ${unpaid ? `<p style="margin:0 0 16px;padding:12px 14px;border-radius:8px;background:#fff4e0;color:#8a5300;">${esc(unpaid)} The customer may have paid with a new order, so check before contacting them.</p>` : ''}
      ${shortage ? `<p style="margin:0 0 16px;padding:12px 14px;border-radius:8px;background:#fdecec;color:#a11d1d;"><strong>Stock was short.</strong> ${esc(shortage)} Check this item before delivering.</p>` : ''}
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${items}</table>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:14px 0 24px;">
        ${row('Subtotal', money(order.subtotal))}${row('Shipping', money(order.shipping))}${row('Total', money(order.total), true)}
      </table>
      <div style="background:#f7f7f5;border-radius:10px;padding:16px;margin-bottom:20px;">
        ${sectionTitle('Deliver to')}
        <strong>${esc(name)}</strong><br>
        ${[c.phone, order.email, address].filter(Boolean).map(esc).join('<br>')}
        ${c.notes ? `<br><br><em>Note: ${esc(c.notes)}</em>` : ''}
      </div>
      ${c.phone ? button(`tel:${c.phone.replace(/[^\d+]/g, '')}`, 'Call customer') : ''}${order.email ? button(`mailto:${order.email}`, 'Email customer', false) : ''}`,
  });
}

export function buildOrderEmail(order, { shortage } = {}) {
  const c = order.customer || {};
  const paid = order.transactionId ? `Paid online with Paystack (${order.channel === 'card' ? 'card' : 'Mobile Money'})` : 'Confirmed by admin';
  const items = (order.items || [])
    .map(i => `- ${i.name}${[i.size, i.color].filter(Boolean).length ? ` (${[i.size, i.color].filter(Boolean).join(', ')})` : ''} x${i.quantity}: ${money(i.price * i.quantity)}`)
    .join('\n');
  const address = [c.address, c.address2, c.city, c.stateRegion, c.postalCode, c.country].filter(Boolean).join(', ');

  return {
    subject: `Order ${order.orderNumber} confirmed - ${money(order.total)}`,
    html: orderHtml(order, { paid, address, shortage }),
    text: [
      shortage ? `WARNING: paid, but stock was short (${shortage}) Check this item before delivering.\n` : null,
      `Order ${order.orderNumber}`,
      paid,
      '',
      items,
      '',
      `Subtotal: ${money(order.subtotal)}`,
      `Shipping: ${money(order.shipping)}`,
      `Total: ${money(order.total)}`,
      '',
      'Deliver to:',
      `${c.firstName || ''} ${c.lastName || ''}`.trim(),
      c.phone,
      order.email,
      address,
      c.notes ? `Note: ${c.notes}` : null,
    ].filter(line => line !== null && line !== undefined).join('\n'),
  };
}

// Alert about an online order that was never paid. Sent once; never throws.
export async function notifyUnpaid(order, reason) {
  const claimed = await Order.findOneAndUpdate({ _id: order._id, unpaidAlertAt: null }, { $set: { unpaidAlertAt: new Date() } });
  if (!claimed) return;
  try {
    const c = order.customer || {};
    const address = [c.address, c.address2, c.city, c.stateRegion, c.postalCode, c.country].filter(Boolean).join(', ');
    const paid = buildOrderEmail(order);
    await sendStoreEmail({
      subject: `NOT PAID: order ${order.orderNumber} - ${money(order.total)}`,
      text: `NOT PAID. Do not deliver.\n${reason}\n\n${paid.text.replace('Confirmed by admin\n', '')}`,
      html: orderHtml(order, { address, unpaid: reason }),
    });
    console.log(`📧 Store emailed about unpaid order ${order.orderNumber}`);
  } catch (err) {
    await Order.updateOne({ _id: order._id }, { $set: { unpaidAlertAt: null } });
    console.error(`❌ Could not email about unpaid order ${order.orderNumber}: ${err.message}`);
  }
}

// Sends once per order. Never throws: an email problem must not undo or block an order.
export async function notifyStore(order, extra) {
  try {
    const claimed = await Order.findOneAndUpdate({ _id: order._id, notifiedAt: null }, { $set: { notifiedAt: new Date() } });
    if (!claimed) return; // already sent
    try {
      await sendStoreEmail(buildOrderEmail(order, extra));
      console.log(`📧 Store emailed about order ${order.orderNumber}`);
    } catch (err) {
      await Order.updateOne({ _id: order._id }, { $set: { notifiedAt: null } });
      throw err;
    }
  } catch (err) {
    console.error(`❌ Could not email the store about order ${order.orderNumber}: ${err.message}`);
  }
}
