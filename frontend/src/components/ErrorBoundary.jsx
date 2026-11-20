import React from "react";
import { AlertTriangle, RefreshCw, Home } from "lucide-react";

/**
 * ErrorBoundary Component
 * Captura excepciones no controladas en el árbol de componentes hijos
 * y muestra una vista amigable y recuperable en lugar de una pantalla en negro.
 */
export default class ErrorBoundary extends React.Component {
  constructor(props) {
    super(props);
    this.state = { hasError: false, error: null, errorInfo: null };
  }

  static getDerivedStateFromError(error) {
    return { hasError: true, error };
  }

  componentDidCatch(error, errorInfo) {
    console.error("[ErrorBoundary] Error capturado en renderizado:", error, errorInfo);
    this.setState({ errorInfo });
  }

  handleRetry = () => {
    this.setState({ hasError: false, error: null, errorInfo: null });
    if (this.props.onRetry) {
      this.props.onRetry();
    } else {
      window.location.reload();
    }
  };

  handleGoHome = () => {
    window.location.href = "/";
  };

  render() {
    if (this.state.hasError) {
      if (this.props.fallback) {
        return this.props.fallback;
      }

      const errorMessage =
        this.state.error?.message ||
        "Se produjo un error inesperado al procesar la vista.";

      return (
        <div className="w-full min-h-[400px] flex items-center justify-center p-6">
          <div className="w-full max-w-xl rounded-3xl bg-gray-900/95 border border-rose-500/30 p-8 sm:p-10 shadow-2xl relative overflow-hidden text-center space-y-6 animate-fadeIn">
            {/* Resplandor decorativo */}
            <div className="absolute -top-16 -right-16 w-48 h-48 bg-rose-500/10 rounded-full blur-3xl pointer-events-none" />
            <div className="absolute -bottom-16 -left-16 w-48 h-48 bg-indigo-500/10 rounded-full blur-3xl pointer-events-none" />

            {/* Ícono de Alerta */}
            <div className="w-16 h-16 rounded-2xl bg-rose-500/15 border border-rose-500/30 text-rose-400 flex items-center justify-center mx-auto shadow-lg shadow-rose-500/10">
              <AlertTriangle className="w-8 h-8" />
            </div>

            {/* Título y Mensaje */}
            <div className="space-y-2">
              <h2 className="text-xl sm:text-2xl font-bold text-white tracking-tight">
                No pudimos cargar esta sección
              </h2>
              <p className="text-sm text-gray-300 leading-relaxed max-w-md mx-auto">
                Ocurrió un problema temporal al cargar los datos. Puedes intentar recargar la sección o regresar al inicio del catálogo.
              </p>
            </div>

            {/* Detalle técnico colapsable */}
            {this.state.error && (
              <details className="text-left bg-gray-950/80 rounded-xl p-3 border border-gray-800 text-xs text-gray-400">
                <summary className="cursor-pointer font-mono text-[11px] text-rose-400 font-semibold select-none">
                  Detalles del error técnico
                </summary>
                <p className="mt-2 font-mono text-[11px] text-rose-300 break-words whitespace-pre-wrap">
                  {errorMessage}
                </p>
              </details>
            )}

            {/* Botones de Acción */}
            <div className="flex flex-col sm:flex-row items-center justify-center gap-3 pt-2">
              <button
                type="button"
                onClick={this.handleRetry}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-semibold text-xs sm:text-sm shadow-lg shadow-indigo-600/30 transition flex items-center justify-center gap-2"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Reintentar</span>
              </button>

              <button
                type="button"
                onClick={this.handleGoHome}
                className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-gray-800 hover:bg-gray-700 text-gray-200 hover:text-white font-semibold text-xs sm:text-sm transition flex items-center justify-center gap-2 border border-gray-700"
              >
                <Home className="w-4 h-4" />
                <span>Volver al Marketplace</span>
              </button>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
