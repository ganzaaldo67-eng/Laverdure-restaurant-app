import { supabase } from './supabase'

export async function validateStock(cart) {
  const tracked = cart.filter((item) => item.track_stock)
  if (!tracked.length) return { ok: true }

  const { data, error } = await supabase
    .from('menu_items')
    .select('id, name, stock_qty, track_stock')
    .in('id', tracked.map((item) => item.id))

  if (error) return { ok: false, message: error.message }

  for (const line of tracked) {
    const row = data.find((item) => item.id === line.id)
    if (!row?.track_stock) continue
    const available = row.stock_qty ?? 0
    if (available < line.quantity) {
      return {
        ok: false,
        message: available <= 0
          ? `${row.name} is out of stock`
          : `Only ${available} left of ${row.name}`,
      }
    }
  }
  return { ok: true }
}

export async function reduceStock(cart, orderId = null) {
  const items = cart
    .filter((line) => line.track_stock)
    .map((line) => ({ menu_item_id: line.id, quantity: Number(line.quantity) }))

  if (!items.length) return { ok: true }

  const { error } = await supabase.rpc('reduce_order_stock', {
    p_items: items,
    p_order_id: orderId,
  })

  if (error) throw error
  return { ok: true }
}

export async function restoreStockFromOrderItems(orderItems, orderId = null) {
  const items = (orderItems || [])
    .filter((line) => line.menu_item_id)
    .map((line) => ({ menu_item_id: line.menu_item_id, quantity: Number(line.quantity) }))

  if (!items.length) return { ok: true, restored: 0 }

  const { data, error } = await supabase.rpc('restore_order_stock', {
    p_items: items,
    p_order_id: orderId,
  })

  if (error) throw error
  return { ok: true, restored: data ?? items.length }
}
