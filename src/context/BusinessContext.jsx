import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useAuth } from './AuthContext'

const BusinessContext = createContext(null)
const STORAGE_KEY = 'laverdure-active-business'

export function BusinessProvider({ children }) {
  const { user, profile } = useAuth()
  const [businesses, setBusinesses] = useState([])
  const [activeBusinessId, setActiveBusinessId] = useState('')
  const [loadingBusinesses, setLoadingBusinesses] = useState(true)
  const [businessError, setBusinessError] = useState('')

  const refreshBusinesses = useCallback(async () => {
    if (!user?.id) {
      setBusinesses([])
      setActiveBusinessId('')
      setLoadingBusinesses(false)
      return
    }
    setLoadingBusinesses(true)
    setBusinessError('')
    try {
      const { data, error } = await supabase
        .from('business_memberships')
        .select('business_id, role, status, businesses(id, name, slug, logo_url, primary_color, accent_color, status, subscription_plan, billing_interval, subscription_status, trial_ends_at, subscription_ends_at)')
        .eq('user_id', user.id)
        .eq('status', 'active')
      if (error) throw error
      const available = (data || [])
        .filter((membership) => membership.businesses?.id && membership.businesses.status === 'active')
        .map((membership) => ({ ...membership.businesses, membershipRole: membership.role }))
      setBusinesses(available)

      const saved = window.localStorage.getItem(STORAGE_KEY)
      const preferred = profile?.business_id
      const nextId = available.some((business) => business.id === saved)
        ? saved
        : available.some((business) => business.id === preferred)
          ? preferred
          : available[0]?.id || ''
      setActiveBusinessId(nextId)
      if (nextId) window.localStorage.setItem(STORAGE_KEY, nextId)
      else window.localStorage.removeItem(STORAGE_KEY)
    } catch (error) {
      console.error('Unable to load business memberships:', error)
      setBusinesses([])
      setBusinessError(error.message || 'Unable to load your businesses.')
    } finally {
      setLoadingBusinesses(false)
    }
  }, [user?.id, profile?.business_id])

  useEffect(() => { refreshBusinesses() }, [refreshBusinesses])

  const switchBusiness = useCallback(async (businessId) => {
    if (!businesses.some((business) => business.id === businessId)) {
      throw new Error('You do not have access to that business.')
    }
    const { error } = await supabase.rpc('switch_active_business', { p_business_id: businessId })
    if (error) throw error
    setActiveBusinessId(businessId)
    window.localStorage.setItem(STORAGE_KEY, businessId)
  }, [businesses])

  const currentBusiness = useMemo(
    () => businesses.find((business) => business.id === activeBusinessId) || null,
    [businesses, activeBusinessId]
  )

  const value = useMemo(() => ({
    businesses, currentBusiness, businessId: currentBusiness?.id || null,
    membershipRole: currentBusiness?.membershipRole || null,
    loadingBusinesses, businessError, switchBusiness, refreshBusinesses,
  }), [businesses, currentBusiness, loadingBusinesses, businessError, switchBusiness, refreshBusinesses])

  return <BusinessContext.Provider value={value}>{children}</BusinessContext.Provider>
}

export function useBusiness() {
  const context = useContext(BusinessContext)
  if (!context) throw new Error('useBusiness must be used inside BusinessProvider')
  return context
}
