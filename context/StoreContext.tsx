'use client'

import React, { createContext, useContext, useState, ReactNode, useEffect, useCallback } from 'react'
import { Product, CartItem, Order, OrderItem } from '@/data'
import { toast } from 'sonner'
import { useLanguage } from '@/context/LanguageContext'
import { fetchProducts } from '@/lib/products'

interface StoreContextType {
  products: Product[]
  productsStatus: 'loading' | 'ready' | 'error'
  refreshProducts: () => Promise<void>
  cart: CartItem[]
  addToCart: (product: Product, quantity: number) => void
  removeFromCart: (productId: string) => void
  updateCartQuantity: (productId: string, quantity: number) => void
  clearCart: () => void
  refillCart: (items: OrderItem[]) => void
  cartTotal: number
  lastOrder: Order | null
  setLastOrder: (order: Order | null) => void
}

const StoreContext = createContext<StoreContextType | undefined>(undefined)

export const StoreProvider = ({ children }: { children: ReactNode }) => {
  const { t } = useLanguage()
  const [products, setProducts] = useState<Product[]>([])
  const [productsStatus, setProductsStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [cart, setCart] = useState<CartItem[]>([])
  const [lastOrder, setLastOrder] = useState<Order | null>(null)

  const refreshProducts = useCallback(async () => {
    try {
      setProducts(await fetchProducts())
      setProductsStatus('ready')
    } catch (error) {
      console.error('Failed to fetch products', error)
      setProductsStatus('error')
    }
  }, [])

  useEffect(() => { refreshProducts() }, [refreshProducts])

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

  // Remet dans le panier les produits d'une commande passée, au prix d'aujourd'hui
  const refillCart = (items: OrderItem[]) => {
    clearCart()
    items.forEach(item => {
      const product = products.find(p => p.id === item.id)
      if (product) addToCart(product, item.quantity)
    })
  }

  const cartTotal = cart.reduce((acc, item) => acc + item.price * item.quantity, 0)

  return (
    <StoreContext.Provider value={{
      products, productsStatus, refreshProducts, cart, addToCart, removeFromCart,
      updateCartQuantity, clearCart, refillCart, cartTotal, lastOrder, setLastOrder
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
