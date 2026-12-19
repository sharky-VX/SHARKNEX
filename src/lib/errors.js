// Error "esperado": se muestra al usuario dentro de una tarjeta decorada
export class CmdError extends Error {
  constructor(message, title = 'AVISO') {
    super(message);
    this.title = title;
    this.user = true;
  }
}

// Error de uso: se muestra el mensaje y la forma correcta de usar el comando
export const usageErr = (msg = 'Faltan datos para ejecutar el comando.') => Object.assign(new CmdError(msg, 'USO'), { showUsage: true });
