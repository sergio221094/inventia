import { Component, inject } from '@angular/core';
import { LoadingService } from '@org/auth';

/**
 * Pantalla de carga global: se superpone a todo mientras hay peticiones a la
 * API que tardan. Debajo, cada pantalla muestra su esqueleto.
 */
@Component({
  selector: 'app-loading-overlay',
  template: `
    @if (loading.visible()) {
      <div class="backdrop" aria-hidden="true"></div>
      <div
        class="panel"
        role="status"
        aria-live="polite"
        aria-label="Cargando datos, un momento por favor"
      >
        <svg class="spinner" viewBox="0 0 64 64" aria-hidden="true">
          <defs>
            <linearGradient id="loading-arc" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stop-color="#93c5fd" />
              <stop offset="100%" stop-color="#2563eb" />
            </linearGradient>
          </defs>
          <circle class="track" cx="32" cy="32" r="26" />
          <circle class="outer" cx="32" cy="32" r="26" />
          <circle class="inner" cx="32" cy="32" r="12" />
        </svg>
        <p class="title">Cargando datos...</p>
        <p class="hint">Un momento, por favor...</p>
      </div>
    }
  `,
  styles: `
    .backdrop {
      position: fixed;
      inset: 0;
      z-index: 2000;
      background: rgb(15 23 42 / 0.35);
      backdrop-filter: blur(2px);
      animation: fade 0.2s ease-out;
    }
    .panel {
      position: fixed;
      top: 50%;
      left: 50%;
      z-index: 2001;
      display: grid;
      justify-items: center;
      gap: 6px;
      width: min(440px, calc(100vw - 48px));
      box-sizing: border-box;
      padding: 28px 24px 24px;
      border-radius: 16px;
      background: #fff;
      box-shadow: 0 20px 50px rgb(15 23 42 / 0.18);
      transform: translate(-50%, -50%);
      animation: pop 0.2s ease-out;
    }
    .spinner {
      width: 68px;
      height: 68px;
      margin-bottom: 14px;

      circle {
        fill: none;
        stroke-linecap: round;
      }
      .track {
        stroke: #eff6ff;
        stroke-width: 6;
      }
      .outer {
        stroke: url(#loading-arc);
        stroke-width: 6;
        stroke-dasharray: 110 54;
        transform-origin: center;
        animation: spin 1s linear infinite;
      }
      .inner {
        stroke: #60a5fa;
        stroke-width: 5;
        stroke-dasharray: 48 28;
        transform-origin: center;
        animation: spin 1.4s linear infinite reverse;
      }
    }
    .title {
      margin: 0;
      color: #0f172a;
      font-size: 1.1rem;
      font-weight: 600;
    }
    .hint {
      margin: 0;
      color: #64748b;
      font-size: 0.9rem;
    }
    @keyframes spin {
      to {
        transform: rotate(360deg);
      }
    }
    @keyframes fade {
      from {
        opacity: 0;
      }
    }
    @keyframes pop {
      from {
        opacity: 0;
        transform: translate(-50%, -48%) scale(0.97);
      }
    }
    @media (prefers-reduced-motion: reduce) {
      .spinner .outer,
      .spinner .inner {
        animation-duration: 3s;
      }
      .backdrop,
      .panel {
        animation: none;
      }
    }
  `,
})
export class LoadingOverlay {
  protected readonly loading = inject(LoadingService);
}
