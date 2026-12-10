import { Component } from '@angular/core';
import { RouterOutlet } from '@angular/router';
import { LoadingOverlay } from './shared/loading-overlay';

@Component({
  imports: [RouterOutlet, LoadingOverlay],
  selector: 'app-root',
  template: '<router-outlet /><app-loading-overlay />',
})
export class App {}
