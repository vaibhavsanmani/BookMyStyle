import { supabase } from '@/lib/supabase';

/**
 * Uploads local image URI to Supabase Storage 'bookmystyle-uploads' bucket
 * and returns the public URL. Falls back to local URI gracefully on offline or policy notes.
 */
export const uploadImageToSupabase = async (uri: string, folder = 'shops'): Promise<string> => {
  try {
    if (!uri || uri.startsWith('http')) {
      return uri; // Already a remote URL
    }

    const fileExt = (uri.split('.').pop() || 'jpg').toLowerCase().split('?')[0];
    const fileName = `${folder}-${Date.now()}-${Math.floor(Math.random() * 10000)}.${fileExt}`;

    const response = await fetch(uri);
    const blob = await response.blob();

    const { data, error } = await supabase.storage
      .from('bookmystyle-uploads')
      .upload(fileName, blob, {
        contentType: fileExt === 'png' ? 'image/png' : 'image/jpeg',
        upsert: true,
      });

    if (error) {
      if (__DEV__) {
        console.log('Supabase storage upload note:', error.message);
      }
      return uri; // Fallback to local URI so image displays instantly without alerts!
    }

    const { data: { publicUrl } } = supabase.storage
      .from('bookmystyle-uploads')
      .getPublicUrl(fileName);

    return publicUrl || uri;
  } catch (err: any) {
    if (__DEV__) {
      console.log('Upload fallback to local URI:', err?.message);
    }
    return uri; // Fallback to local URI so image displays instantly!
  }
};
