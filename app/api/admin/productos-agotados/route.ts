import { NextRequest, NextResponse } from "next/server"
import { verificarAdmin } from "../_lib"
import { getSupabaseAdmin } from "@/lib/supabase-admin"

// Gestión de la pestaña "Agotados en vitrina" del admin.
//   GET            → lista los productos marcados (mostrar_agotado = true).
//   GET ?q=texto   → busca productos por nombre O laboratorio (para agregar de a uno).
//   GET ?labs=1    → lista los laboratorios con cuántos productos tienen y cuántos
//                    ya están en vitrina (para agregar/quitar en masa).
//   POST {laboratorio, mostrar} → marca/desmarca TODOS los productos de ese laboratorio.
// El marcado/desmarcado de a uno se hace con PATCH /api/admin/productos/[id].
export async function GET(req: NextRequest) {
  if (!await verificarAdmin(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 })
  }

  const q = (req.nextUrl.searchParams.get("q") ?? "").trim()
  const labsMode = req.nextUrl.searchParams.get("labs") === "1"
  const db = getSupabaseAdmin()
  const SELECT = "id, nombre, precio_venta, stock, categoria, laboratorio, imagen_url, oculto_tienda, mostrar_agotado"

  // ── Lista de laboratorios con conteos ────────────────────────────────────
  if (labsMode) {
    const map = new Map<string, { laboratorio: string; total: number; en_vitrina: number }>()
    let desde = 0
    while (true) {
      const { data, error } = await db
        .from("productos")
        .select("laboratorio, mostrar_agotado")
        .range(desde, desde + 999)
      if (error) return NextResponse.json({ error: error.message }, { status: 500 })
      if (!data || data.length === 0) break
      for (const p of data) {
        const lab = p.laboratorio
        if (!lab || !lab.trim()) continue
        const m = map.get(lab) ?? { laboratorio: lab, total: 0, en_vitrina: 0 }
        m.total++
        if (p.mostrar_agotado) m.en_vitrina++
        map.set(lab, m)
      }
      if (data.length < 1000) break
      desde += 1000
    }
    const labs = [...map.values()].sort((a, b) => a.laboratorio.localeCompare(b.laboratorio, "es", { sensitivity: "base" }))
    return NextResponse.json(labs)
  }

  // ── Búsqueda por nombre o laboratorio (para agregar de a uno) ────────────
  if (q) {
    const { data, error } = await db
      .from("productos")
      .select(SELECT)
      .or(`nombre.ilike.%${q}%,laboratorio.ilike.%${q}%`)
      .order("nombre", { ascending: true })
      .limit(50)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    return NextResponse.json(data ?? [])
  }

  // ── Lista de TODOS los marcados (paginada, puede haber muchos) ────────────
  const marcados: unknown[] = []
  let desde = 0
  while (true) {
    const { data, error } = await db
      .from("productos")
      .select(SELECT)
      .eq("mostrar_agotado", true)
      .order("nombre", { ascending: true })
      .range(desde, desde + 999)
    if (error) return NextResponse.json({ error: error.message }, { status: 500 })
    if (!data || data.length === 0) break
    marcados.push(...data)
    if (data.length < 1000) break
    desde += 1000
  }
  return NextResponse.json(marcados)
}

// ── Acción masiva: agregar/quitar de vitrina todos los de un laboratorio ────
export async function POST(req: NextRequest) {
  if (!await verificarAdmin(req)) {
    return NextResponse.json({ error: "No autorizado" }, { status: 401 })
  }

  const { laboratorio, mostrar } = await req.json()
  if (!laboratorio || typeof laboratorio !== "string") {
    return NextResponse.json({ error: "Falta el laboratorio" }, { status: 400 })
  }

  const db = getSupabaseAdmin()
  const { data, error } = await db
    .from("productos")
    .update({ mostrar_agotado: !!mostrar })
    .eq("laboratorio", laboratorio)
    .select("id")

  if (error) return NextResponse.json({ error: error.message }, { status: 500 })
  return NextResponse.json({ ok: true, afectados: data?.length ?? 0 })
}
