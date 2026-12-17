/**
 * Nombres de producto largos sin espacios ("NEGRO/CELESTE/BLANCO") desbordaban tarjetas y
 * modales. Agrega un punto de corte invisible después de "/" para que el renglón se parta
 * ahí antes que en el medio de una palabra. Usar solo para mostrar, nunca para guardar.
 */
export function nombreCortable(nombre: string | null | undefined): string {
  return (nombre ?? '').replace(/\//g, '/\u200B')
}
