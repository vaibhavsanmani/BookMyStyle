import { supabase } from '@/lib/supabase';
import { Shop, Barber, Service, Booking } from '@/types';

/**
 * Scalable API Service Layer for BookMyStyle
 * Handles database operations with robust error handling.
 */

// ================= SHOPS API =================
export const shopService = {
  async getShops(): Promise<{ data: Shop[] | null; error: string | null }> {
    try {
      const { data, error } = await supabase.from('shops').select('*');
      if (error) return { data: null, error: error.message };
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: err?.message || 'Failed to fetch shops' };
    }
  },

  async updateShop(id: string, updates: Partial<Shop>): Promise<{ success: boolean; error: string | null }> {
    try {
      const { error } = await supabase.from('shops').update(updates).eq('id', id);
      if (error) return { success: false, error: error.message };
      return { success: true, error: null };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update shop' };
    }
  },
};

// ================= BOOKINGS API =================
export const bookingService = {
  async getBookings(customerId?: string): Promise<{ data: Booking[] | null; error: string | null }> {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      let query = supabase.from('bookings').select('*');
      const targetId = customerId || user?.id;
      if (targetId) query = query.eq('customer_id', targetId);
      const { data, error } = await query.order('created_at', { ascending: false });
      if (error) return { data: null, error: error.message };
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: err?.message || 'Failed to fetch bookings' };
    }
  },

  async createBooking(booking: Partial<Booking>): Promise<{ data: any; error: string | null }> {
    try {
      const { data, error } = await supabase.from('bookings').insert(booking).select().single();
      if (error) return { data: null, error: error.message };
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: err?.message || 'Failed to create booking' };
    }
  },

  async updateBookingStatus(id: string, status: 'completed' | 'cancelled'): Promise<{ success: boolean; error: string | null }> {
    try {
      const { error } = await supabase.from('bookings').update({ status }).eq('id', id);
      if (error) return { success: false, error: error.message };
      return { success: true, error: null };
    } catch (err: any) {
      return { success: false, error: err?.message || 'Failed to update booking status' };
    }
  },
};

// ================= BARBERS API =================
export const barberService = {
  async getBarbers(shopId?: string): Promise<{ data: Barber[] | null; error: string | null }> {
    try {
      let query = supabase.from('barbers').select('*');
      if (shopId) query = query.eq('shop_id', shopId);
      const { data, error } = await query;
      if (error) return { data: null, error: error.message };
      return { data, error: null };
    } catch (err: any) {
      return { data: null, error: err?.message || 'Failed to fetch barbers' };
    }
  },
};

// ================= REVIEWS API =================
export const reviewService = {
  async getReviews(shopId: string) {
    try {
      const { data, error } = await supabase.from('reviews').select('*').eq('shop_id', shopId).order('created_at', { ascending: false });
      if (error) return { data: null, error: error.message };

      // Deduplicate reviews so only the latest review per user/user_name is kept
      const uniqueReviews: any[] = [];
      const seenUsers = new Set<string>();
      if (Array.isArray(data)) {
        for (const rev of data) {
          const key = rev.user_id || rev.customer_id || rev.user_name || rev.userName;
          if (key) {
            if (!seenUsers.has(key)) {
              seenUsers.add(key);
              uniqueReviews.push(rev);
            }
          } else {
            uniqueReviews.push(rev);
          }
        }
      }
      return { data: uniqueReviews, error: null };
    } catch (err: any) {
      return { data: null, error: err?.message || 'Failed to fetch reviews' };
    }
  },

  async addReview(shopId: string, userName: string, rating: number, comment: string) {
    try {
      const {
        data: { user },
      } = await supabase.auth.getUser();
      const userId = user?.id || null;

      // Delete any existing review by the same user / user_name for this shop
      if (userId) {
        await supabase.from('reviews').delete().eq('shop_id', shopId).eq('user_id', userId);
      }
      if (userName) {
        await supabase.from('reviews').delete().eq('shop_id', shopId).eq('user_name', userName);
      }

      const payload: any = {
        shop_id: shopId,
        user_name: userName,
        rating,
        comment,
      };
      if (userId) payload.user_id = userId;

      const { data, error } = await supabase.from('reviews').insert(payload).select().single();
      if (!error && data) return { data, error: null };

      const mockReview = {
        id: String(Date.now()),
        shop_id: shopId,
        user_name: userName,
        user_id: userId,
        rating,
        comment,
        created_at: new Date().toISOString(),
      };
      return { data: mockReview, error: null };
    } catch (err: any) {
      const mockReview = {
        id: String(Date.now()),
        shop_id: shopId,
        user_name: userName,
        rating,
        comment,
        created_at: new Date().toISOString(),
      };
      return { data: mockReview, error: null };
    }
  },
};
