import {
  HttpClient,
  provideHttpClient,
  withInterceptors,
} from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import {
  LOADING_MIN_VISIBLE_MS,
  LOADING_SHOW_DELAY_MS,
  LoadingService,
  loadingInterceptor,
  requestContext,
} from './loading';

describe('pantalla de carga', () => {
  let loading: LoadingService;
  let http: HttpClient;
  let backend: HttpTestingController;

  beforeEach(() => {
    vi.useFakeTimers();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptors([loadingInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    loading = TestBed.inject(LoadingService);
    http = TestBed.inject(HttpClient);
    backend = TestBed.inject(HttpTestingController);
  });

  afterEach(() => vi.useRealTimers());

  it('una respuesta rápida no la muestra', () => {
    http.get('/api/x').subscribe();
    expect(loading.busy()).toBe(true);
    vi.advanceTimersByTime(LOADING_SHOW_DELAY_MS - 50);
    backend.expectOne('/api/x').flush({});
    vi.advanceTimersByTime(1000);
    expect(loading.visible()).toBe(false);
    expect(loading.busy()).toBe(false);
  });

  it('una lenta la muestra y la deja un mínimo antes de ocultarla', () => {
    http.get('/api/x').subscribe();
    vi.advanceTimersByTime(LOADING_SHOW_DELAY_MS);
    expect(loading.visible()).toBe(true);
    backend.expectOne('/api/x').flush({});
    expect(loading.visible()).toBe(true);
    vi.advanceTimersByTime(LOADING_MIN_VISIBLE_MS);
    expect(loading.visible()).toBe(false);
  });

  it('sigue visible mientras quede alguna petición, también si falla', () => {
    http.get('/api/a').subscribe({ error: () => undefined });
    http.get('/api/b').subscribe();
    vi.advanceTimersByTime(LOADING_SHOW_DELAY_MS);
    backend.expectOne('/api/a').flush(null, { status: 500, statusText: 'x' });
    vi.advanceTimersByTime(LOADING_MIN_VISIBLE_MS);
    expect(loading.visible()).toBe(true);
    backend.expectOne('/api/b').flush({});
    vi.advanceTimersByTime(LOADING_MIN_VISIBLE_MS);
    expect(loading.visible()).toBe(false);
  });

  it('las silenciosas no cuentan', () => {
    http
      .get('/api/buscar', { context: requestContext({ silent: true }) })
      .subscribe();
    expect(loading.busy()).toBe(false);
    vi.advanceTimersByTime(LOADING_SHOW_DELAY_MS);
    expect(loading.visible()).toBe(false);
    backend.expectOne('/api/buscar').flush({});
  });
});
