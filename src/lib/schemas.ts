import { z } from "zod";

export const ReserveSchema = z.object({
  productId: z.string().cuid(),
  warehouseId: z.string().cuid(),
  quantity: z.number().int().min(1).max(100),
});
export type ReserveInput = z.infer<typeof ReserveSchema>;

export const ReservationStatusSchema = z.enum(["PENDING", "CONFIRMED", "RELEASED"]);
export type ReservationStatus = z.infer<typeof ReservationStatusSchema>;

export interface ReservationResponse {
  id: string;
  status: ReservationStatus;
  quantity: number;
  expiresAt: string; // ISO string
  createdAt: string;
  product: { id: string; name: string; price: number; imageUrl: string | null };
  warehouse: { id: string; name: string; location: string };
}

export interface ProductWithStock {
  id: string;
  name: string;
  description: string;
  imageUrl: string | null;
  price: number;
  stock: {
    warehouseId: string;
    warehouseName: string;
    warehouseLocation: string;
    total: number;
    reserved: number;
    available: number;
  }[];
}

export interface WarehouseResponse {
  id: string;
  name: string;
  location: string;
}
