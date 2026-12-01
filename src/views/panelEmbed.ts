import { createContext, useContext } from 'react';

/**
 * Los paneles (Biblioteca, Banda, Pistas…) nacieron como ventanas encima del
 * escenario. Dentro de una sección de la app se muestran «incrustados»: sin
 * fondo oscuro, sin botón de cerrar y sin título propio (lo pone la sección).
 */
export const PanelEmbed = createContext(false);

export const usePanelEmbedded = () => useContext(PanelEmbed);
