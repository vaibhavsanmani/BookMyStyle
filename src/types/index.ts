export type UserRole = 'customer' | 'owner' | 'barber';

export interface UserProfile {
  id: string;
  fullName: string;
  email: string;
  phone?: string;
  gender?: 'Male' | 'Female' | 'Other';
  role: UserRole;
  createdAt?: string;
}

export interface Service {
  id: string;
  shopId?: string;
  name: string;
  duration: string;
  price: number | string;
  description?: string;
  category?: string;
}

export interface Barber {
  id: string;
  shopId?: string;
  name: string;
  role: string;
  avatar: string;
  rating?: number;
  status?: 'Active' | 'On Break' | 'Off Duty';
  servicesDone?: number;
  revenueGenerated?: string;
}

export interface Shop {
  id: string;
  name: string;
  type: 'UNISEX' | 'MEN' | 'WOMEN';
  address: string;
  rating: number;
  reviewsCount: number;
  imageUrl: string;
  about?: string;
  amenities?: string[];
  hours?: string;
  services?: Service[];
  barbers?: Barber[];
}

export interface Booking {
  id: string;
  customerId?: string;
  customerName?: string;
  shopId?: string;
  shopName?: string;
  barberId?: string;
  barberName?: string;
  services: Service[];
  date: string;
  time: string;
  totalPrice: string;
  status: 'upcoming' | 'completed' | 'cancelled';
  phone?: string;
  isOffline?: boolean;
}
