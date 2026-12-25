'use client'

import React, { createContext, useContext, useState, ReactNode, useEffect } from 'react'
import { Product, CartItem, Order, PRODUCTS } from '@/data'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { useAuth } from '@/context/AuthContext'
import { fetchOrders as fetchOrdersFromServer, saveOrderProgress } from '@/lib/orders'
import { isAdmin } from '@/utils/admin'

interface StoreContextType {
  products: Product[]
  orders: Order[]
  cart: CartItem[]
  addToCart: (product: Product, quantity: number) => void
  removeFromCart: (productId: string) => void
  updateCartQuantity: (productId: string, quantity: number) => void
  clearCart: () => void
  cartTotal: number
  lastOrder: Order | null
  setLastOrder: (order: Order | null) => void
  refreshOrders: () => Promise<void>
  addProduct: (product: Product) => void
  updateProduct: (product: Product) => void
  deleteProduct: (productId: string) => void
  addOrder: (order: Order) => void
  updateOrder: (order: Order) => void
}

const StoreContext = createContext<StoreContextType | undefined>(undefined)

export const StoreProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useLanguage()
  const { user } = useAuth()
  const canManageOrders = isAdmin(user?.email)
  const [products, setProducts] = useState<Product[]>(PRODUCTS)
  const [orders, setOrders] = useState<Order[]>([])
  const [cart, setCart] = useState<CartItem[]>([])
  const [lastOrder, setLastOrder] = useState<Order | null>(null)

  // Seule l'administration a besoin de la liste complète des commandes
  const fetchOrders = async () => {
    if (!canManageOrders) { setOrders([]); return }
    try {
      setOrders(await fetchOrdersFromServer())
    } catch (error) {
      console.error('Failed to fetch orders', error)
    }
  }

  useEffect(() => {
    fetchOrders()
  }, [canManageOrders])

  const addToCart = (product: Product, quantity: number) => {
    setCart(prev => {
      const existing = prev.find(item => item.id === product.id)
      if (existing) {
        toast.success(t('toast.quantityUpdated'))
        return prev.map(item =>
          item.id === product.id ? { ...item, quantity: item.quantity + quantity } : item
        )
      }
      toast.success(t('toast.addedToCart'))
      return [...prev, { ...product, quantity }]
    })
  }

  const removeFromCart = (productId: string) => {
    setCart(prev => prev.filter(item => item.id !== productId))
    toast.info(t('toast.removedFromCart'))
  }

  const updateCartQuantity = (productId: string, quantity: number) => {
    if (quantity <= 0) { removeFromCart(productId); return }
    setCart(prev => prev.map(item => item.id === productId ? { ...item, quantity } : item))
  }

  const clearCart = () => setCart([])
  const cartTotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0)

  const addProduct = (product: Product) => { setProducts(prev => [...prev, product]); toast.success('Produit ajouté') }
  const updateProduct = (updated: Product) => { setProducts(prev => prev.map(p => p.id === updated.id ? updated : p)); toast.success('Produit mis à jour') }
  const deleteProduct = (productId: string) => { setProducts(prev => prev.filter(p => p.id !== productId)); toast.success('Produit supprimé') }

  const addOrder = (order: Order) => {
    setOrders(prev => [order, ...prev])
    order.items.forEach(item => {
      setProducts(prev => prev.map(p => p.id === item.id
        ? { ...p, stockQuantity: Math.max(0, p.stockQuantity - item.quantity), inStock: p.stockQuantity - item.quantity > 0 }
        : p
      ))
    })
  }

  const updateOrder = async (updatedOrder: Order) => {
    setOrders(prev => prev.map(o => o.id === updatedOrder.id ? updatedOrder : o))
    try {
      await saveOrderProgress(updatedOrder)
      toast.success(t('toast.orderUpdated'))
    } catch (error) {
      console.error('Failed to update order', error)
      toast.error(t('toast.orderUpdateError'))
    }
  }

  return (
    <StoreContext.Provider value={{
      products, orders, cart, addToCart, removeFromCart, updateCartQuantity,
      clearCart, cartTotal, lastOrder, setLastOrder, refreshOrders: fetchOrders,
      addProduct, updateProduct, deleteProduct, addOrder, updateOrder
    }}>
      {children}
    </StoreContext.Provider>
  )
}

export const useStore = () => {
  const context = useContext(StoreContext)
  if (!context) throw new Error('useStore must be used within a StoreProvider')
  return context
}
