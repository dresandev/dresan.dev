export const WARP_SETTINGS = {
  /** Alto de la sección, en svh: más alto = más scroll para la misma animación. */
  sectionHeight: 1200,
  /** `scrub` de ScrollTrigger: segundos que tarda la animación en alcanzar al scroll. */
  scrub: 1,

  model: {
    /** Tamaño en reposo, en unidades de mundo (el canvas mide ~5.4 de alto). */
    size: 0.6,
    /** Escala al terminar la animación, relativa a `size`. */
    endScale: 1.2,
    /**
     * Centro del modelo en el stage al empezar (≤ 0.5) y al terminar (≥ 0.5), en fracción de su
     * alto desde arriba. El zoom empieza cuando, con el scroll, llega al centro del viewport.
     */
    startY: 0.1,
    endY: 0.5,
    /** Pose en reposo (radianes): z es el giro en diagonal a la izquierda. */
    rest: { x: 0.1584, y: -0.1816, z: 0.9484 },
    /** Progreso en el que el modelo termina de cubrir la pantalla (el zoom empieza al llegar al centro). */
    zoomInEnd: 0.13,
    /** Progreso en el que el modelo empieza a volver (termina poco después de soltarse la sección). */
    zoomOutStart: 0.87,
    /** Vueltas sobre sí mismo mientras crece. */
    spins: 1,
    fovRest: 30,
    fovZoom: 72,
    /** Margen sobre la escala que cubre toda la pantalla, por la perspectiva del bisel. */
    coverMargin: 1.05,
  },

  interior: {
    /** Recorrer toda la sección equivale a este tiempo de animación interior (s). */
    scrollSeconds: 19,
    speed: 0.4,
    density: 0.3,
    width: 0.25,
    length: 0.25,
    twist: 1,
    linesOpacity: 0.2,
    linesLength: 0.7,
    /** Cuánto estira las líneas la velocidad del scroll. */
    stretch: 15,
    ringColors: ["hsl(173.4 80.4% 40%)", "hsl(238.7 83.5% 66.7%)", "hsl(198.4 93.2% 59.6%)"],
  },

  globe: {
    color: "hsl(82 84.5% 67.1%)",
    /** Duración (s) del trazado del globo al entrar. */
    duration: 1.2,
    /** Duración (s) del borrado del globo al salir: el siguiente texto espera a que termine. */
    exitDuration: 0.8,
    turnSpeed: 0.55,
    lineWidth: 1.8,
  },

  texts: {
    /** Velocidad de la entrada de los textos (1 = 0.4 s). Al salir desaparecen al instante. */
    speed: 0.5,
    /** Escalonado de las letras al entrar: 0 = todas a la vez, más = una tras otra. */
    letterSpread: 2,
    /**
     * Progreso en el que aparece cada elemento. Se queda a la vista hasta que el scroll cruza el
     * umbral del siguiente (que lo reemplaza); en sentido contrario, igual.
     */
    thresholds: { a: 0.06, b: 0.25, labels: 0.45, c: 0.7 },
    /** Desfase (s) entre una etiqueta y la siguiente. */
    labelStagger: 0.06,
    /** Cuánto sube el titular final al salir del túnel, en alturas de viewport. */
    rise: 0.335,
  },
}

export type WarpSettings = typeof WARP_SETTINGS
