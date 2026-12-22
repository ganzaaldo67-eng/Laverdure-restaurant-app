import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useAuth } from '../context/AuthContext'
import { validateStock, reduceStock } from '../lib/stock'
import { useBusiness } from '../context/BusinessContext'

export default function TakeOrder() {
  const { user } = useAuth()
  const { businessId } = useBusiness()
  const [searchParams] = useSearchParams()
  const [menu, setMenu] = useState([])
  const [cart, setCart] = useState([])
  const [table, setTable] = useState(searchParams.get('table') || '')
  const [customer, setCustomer] = useState('')
  const [notes, setNotes] = useState('')
  const [search, setSearch] = useState('')
  const [loading, setLoading] = useState(true)
  const [submitting, setSubmitting] = useState(false)
  const [openOrder, setOpenOrder] = useState(null)

  useEffect(() => {
    if (!businessId) { setLoading(false); return }
    supabase
      .from('menu_items')
.select('*')
      .eq('business_id', businessId)
      .order('category')
      .order('name')
      .then(({ data }) => {
        setMenu(data || [])
        setLoading(false)
      })
  }, [businessId])

  useEffect(() => {
    if (!businessId) return
    const tableNum = parseInt(table)
    if (!tableNum || tableNum < 1) {
      setOpenOrder(null)
      return
    }

    let cancelled = false
    async function checkOpenOrder() {
      const { data } = await supabase
        .from('orders')
        .select('id, total, status, customer_name, notes, order_items(name, quantity)')
        .eq('business_id', businessId)
        .eq('business_id', businessId)
        .eq('table_number', tableNum)
        .neq('status', 'paid')
        .order('created_at', { ascending: false })
        .limit(1)

      if (!cancelled) {
        setOpenOrder(data && data.length > 0 ? data[0] : null)
        if (data && data[0]?.customer_name && !customer) {
          setCustomer(data[0].customer_name)
        }
      }
    }
    checkOpenOrder()
    return () => {
      cancelled = true
    }
  }, [table, businessId])

  function addToCart(item) {
    if (item.track_stock && (item.stock_qty ?? 0) <= 0) return

    setCart((prev) => {
      const existing = prev.find((c) => c.id === item.id)
      const currentQty = existing ? existing.quantity : 0
      if (item.track_stock && currentQty + 1 > (item.stock_qty ?? 0)) {
        alert(`Only ${item.stock_qty} left of ${item.name}`)
        return prev
      }
      if (existing) {
        return prev.map((c) =>
          c.id === item.id ? { ...c, quantity: c.quantity + 1 } : c
        )
      }
      return [...prev, { ...item, quantity: 1 }]
    })
  }

  function updateQty(id, delta) {
    setCart((prev) =>
      prev
        .map((c) => {
          if (c.id !== id) return c
          const nextQty = c.quantity + delta
          if (delta > 0 && c.track_stock && nextQty > (c.stock_qty ?? 0)) {
            alert(`Only ${c.stock_qty} left of ${c.name}`)
            return c
          }
          return { ...c, quantity: nextQty }
        })
        .filter((c) => c.quantity > 0)
    )
  }

  const total = cart.reduce((s, c) => s + Number(c.price) * c.quantity, 0)
  const filtered = menu.filter(
    (m) =>
      m.name.toLowerCase().includes(search.toLowerCase()) ||
      m.category.toLowerCase().includes(search.toLowerCase())
  )

  async function placeOrder() {
    const tableNum = parseInt(table)
    if (!tableNum || tableNum < 1) {
      alert('Enter table number')
      return
    }
    if (cart.length === 0) {
      alert('Add items first')
      return
    }

    setSubmitting(true)
    try {
      const stockCheck = await validateStock(cart)
      if (!stockCheck.ok) {
        alert(stockCheck.message)
        setSubmitting(false)
        return
      }

      const { data: existingOrders, error: findError } = await supabase
        .from('orders')
        .select('id, total, notes')
        .eq('table_number', tableNum)
        .neq('status', 'paid')
        .order('created_at', { ascending: false })
        .limit(1)

      if (findError) throw findError

      let orderId
      let newTotal = total
      const hadExisting = existingOrders && existingOrders.length > 0

      if (hadExisting) {
        orderId = existingOrders[0].id
        newTotal = Number(existingOrders[0].total) + total

        const mergedNotes = notes.trim()
          ? `${existingOrders[0].notes || ''}${existingOrders[0].notes ? ' | ' : ''}${notes.trim()}`
          : existingOrders[0].notes

        const { error: updateError } = await supabase
          .from('orders')
          .update({
            total: newTotal,
            notes: mergedNotes,
            updated_at: new Date().toISOString(),
          })
          .eq('id', orderId)
          .eq('business_id', businessId)

        if (updateError) throw updateError
      } else {
        const { data: order, error } = await supabase
          .from('orders')
          .insert({
            business_id: businessId,
            table_number: tableNum,
            customer_name: customer.trim() || 'Guest',
            notes: notes.trim() || null,
            total,
            status: 'pending',
            source: 'staff',
            created_by: user?.id,
          })
          .select()
          .single()

        if (error) throw error
        orderId = order.id
      }

      const items = cart.map((c) => ({
        business_id: businessId,
        order_id: orderId,
        menu_item_id: c.id,
        name: c.name,
        price: c.price,
        quantity: c.quantity,
      }))

      const { error: itemsError } = await supabase.from('order_items').insert(items)
      if (itemsError) throw itemsError

      await reduceStock(cart, orderId)

      setCart([])
      setNotes('')
      alert(
        hadExisting
          ? `Items added to Table ${tableNum}'s existing order`
          : `New order created for Table ${tableNum}`
      )

      setOpenOrder((prev) => (prev ? { ...prev, total: newTotal } : prev))

      // refresh menu stock numbers
      const { data: fresh } = await supabase
        .from('menu_items')
.select('*')
        .eq('business_id', businessId)
        .order('category')
        .order('name')
      setMenu(fresh || [])
    } catch (err) {
      alert(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <div className="space-y-4 text-white">
      <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4 grid sm:grid-cols-2 gap-3">
        <div>
          <label className="block text-sm text-zinc-400 mb-1">Table number *</label>
          <input
            type="number"
            min="1"
            value={table}
            onChange={(e) => setTable(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-zinc-700 bg-zinc-800 text-white"
          />
        </div>
        <div>
          <label className="block text-sm text-zinc-400 mb-1">Customer name</label>
          <input
            value={customer}
            onChange={(e) => setCustomer(e.target.value)}
            className="w-full px-3 py-2 rounded-lg border border-zinc-700 bg-zinc-800 text-white"
          />
        </div>
      </div>

      {openOrder && (
        <div className="rounded-xl border border-amber-600/50 bg-amber-950/40 p-4">
          <div className="font-semibold text-amber-300">
            Table {table} already has an open order
          </div>
          <div className="text-sm text-amber-200/80 mt-1">
            Status: <span className="capitalize font-medium">{openOrder.status}</span>
            {' · '}
            Current total: RWF {Number(openOrder.total).toLocaleString()}
          </div>
          {openOrder.order_items?.length > 0 && (
            <div className="text-xs text-amber-200/70 mt-2">
              Existing items:{' '}
              {openOrder.order_items.map((i) => `${i.quantity}× ${i.name}`).join(', ')}
            </div>
          )}
          <p className="text-sm text-amber-100 mt-2 font-medium">
            New items you add will be combined into this same order.
          </p>
        </div>
      )}

      <input
        type="search"
        value={search}
        onChange={(e) => setSearch(e.target.value)}
        placeholder="Search menu..."
        className="w-full px-3 py-2 rounded-lg border border-zinc-700 bg-zinc-900 text-white"
      />

      {loading ? (
        <p className="text-zinc-500">Loading menu...</p>
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {filtered.map((item) => {
            const inCart = cart.find((c) => c.id === item.id)
            const outOfStock = item.track_stock && (item.stock_qty ?? 0) <= 0
            const lowStock =
              item.track_stock &&
              (item.stock_qty ?? 0) > 0 &&
              (item.stock_qty ?? 0) <= (item.low_stock_threshold ?? 5)

            return (
              <button
                key={item.id}
                disabled={outOfStock}
                onClick={() => addToCart(item)}
                className={`text-left p-3 rounded-xl border ${
                  outOfStock
                    ? 'opacity-50 cursor-not-allowed border-zinc-800 bg-zinc-900'
                    : inCart
                      ? 'border-white bg-zinc-800'
                      : 'border-zinc-800 bg-zinc-900'
                }`}
              >
                <div className="text-xs text-zinc-400 mb-1">{item.category}</div>
                <div className="font-medium text-sm">{item.name}</div>
                <div className="text-sm mt-1">RWF {Number(item.price).toLocaleString()}</div>
                {outOfStock ? (
                  <div className="mt-1 text-xs text-red-400 font-medium">Out of stock</div>
                ) : lowStock ? (
                  <div className="mt-1 text-xs text-amber-400">Only {item.stock_qty} left</div>
                ) : null}
                {inCart && !outOfStock && (
                  <div className="mt-1 text-xs font-medium">×{inCart.quantity}</div>
                )}
              </button>
            )
          })}
        </div>
      )}

      {cart.length > 0 && (
        <div className="bg-zinc-900 border border-zinc-800 rounded-xl p-4">
          <div className="flex justify-between items-center mb-3">
            <h3 className="font-medium">{openOrder ? 'Items to add' : 'New order'}</h3>
            <span className="text-lg font-semibold">RWF {total.toLocaleString()}</span>
          </div>
          <div className="space-y-2 mb-3">
            {cart.map((c) => (
              <div key={c.id} className="flex items-center justify-between text-sm">
                <span>{c.name}</span>
                <div className="flex items-center gap-2">
                  <button
                    onClick={() => updateQty(c.id, -1)}
                    className="w-6 h-6 border border-zinc-700 rounded"
                  >
                    −
                  </button>
                  <span>{c.quantity}</span>
                  <button
                    onClick={() => updateQty(c.id, 1)}
                    className="w-6 h-6 border border-zinc-700 rounded"
                  >
                    +
                  </button>
                </div>
              </div>
            ))}
          </div>
          <textarea
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            placeholder="Extra notes for these items..."
            rows={2}
            className="w-full px-3 py-2 rounded-lg border border-zinc-700 bg-zinc-800 text-sm mb-3 text-white"
          />
          <div className="flex gap-2 justify-end">
            <button
              onClick={() => setCart([])}
              className="px-4 py-2 rounded-lg border border-zinc-700 text-sm"
            >
              Clear
            </button>
            <button
              onClick={placeOrder}
              disabled={submitting}
              className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium disabled:opacity-50"
            >
              {submitting
                ? 'Saving...'
                : openOrder
                  ? 'Add to existing order'
                  : 'Place order'}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}