import { Component, EventEmitter, Input, Output } from '@angular/core';
import { ReactiveFormsModule, FormBuilder, FormGroup, Validators } from '@angular/forms';
import { CommonModule } from '@angular/common';
import { Book, CreateBook } from '../../models/book.model';
import { GeminiLocation } from '../../models/gemini-location.model';
import { BookService } from '../../services/book.service';
import { MapViewComponent } from '../map-view/map-view.component';
import { RouterLink } from '@angular/router';

@Component({
  selector: 'app-book-form',
  standalone: true,
  imports: [ReactiveFormsModule, CommonModule, MapViewComponent, RouterLink],
  templateUrl: './book-form.component.html',
  styleUrl: './book-form.component.scss'
})
export class BookFormComponent {
  @Output() bookSubmitted = new EventEmitter<{ book: CreateBook, location?: GeminiLocation }>();
  @Output() cancelled = new EventEmitter<void>();
  @Input() editBook?: Book;

  form: FormGroup;
  suggestedLocation?: GeminiLocation;
  locationConfirmed = false;
  isLoadingSuggestion = false;
  suggestionError = '';
  adjustedCoords?: { lat: number, lng: number };

  // Lista default, folosita pana vine raspunsul din backend (sau daca backend-ul nu o expune)
  genres: string[] = ['Fiction', 'Non-fiction', 'Fantasy', 'Thriller', 'Romance',
    'Mystery', 'Historical', 'Science Fiction', 'Biography', 'Other'];

  duplicateWarning = '';
  duplicateBookId?: number;

  constructor(private fb: FormBuilder, private bookService: BookService) {
    this.form = this.fb.group({
      title: ['', Validators.required],
      author: ['', Validators.required],
      genre: [''],
      rating: [null, [Validators.min(1), Validators.max(5)]],
      dateRead: [''],
      notes: [''],
      isbn: ['']
    });
  }

  // La editare, daca genul cartii (de ex. din import CSV) nu e in lista, il adaugam ca sa nu dispara din select
  private withCurrentGenre(list: string[]): string[] {
    const current = this.editBook?.genre;
    return current && !list.includes(current) ? [...list, current] : list;
  }

  ngOnInit(): void {
    this.bookService.getGenres().subscribe({
      next: (genres) => {
        if (genres?.length) {
          this.genres = this.withCurrentGenre(genres);
        }
      },
      error: () => { /* ramane lista default */ }
    });

    if (this.editBook) {
      this.genres = this.withCurrentGenre(this.genres);
      this.form.patchValue({
        title: this.editBook.title,
        author: this.editBook.author,
        genre: this.editBook.genre,
        rating: this.editBook.rating,
        dateRead: this.editBook.dateRead
          ? new Date(this.editBook.dateRead).toISOString().split('T')[0]
          : '',
        notes: this.editBook.notes,
        isbn: this.editBook.isbn
      });
    }
  }

  get canSuggest(): boolean {
    return this.form.get('title')?.valid === true &&
      this.form.get('author')?.value?.trim().length > 0;
  }

  onSuggestLocation(): void {
    const title = this.form.get('title')?.value;
    const author = this.form.get('author')?.value;

    if (!title || !author) return;

    this.isLoadingSuggestion = true;
    this.suggestionError = '';
    this.suggestedLocation = undefined;
    this.locationConfirmed = false;
    this.adjustedCoords = undefined;

    this.bookService.suggestLocation({ title, author }).subscribe({
      next: (location) => {
        this.suggestedLocation = location;
        this.isLoadingSuggestion = false;
      },
      error: () => {
        this.suggestionError = 'Could not get location suggestion. Try again in a moment.';
        this.isLoadingSuggestion = false;
      }
    });
  }

  onConfirmLocation(): void {
    this.locationConfirmed = true;
  }

  onLocationAdjusted(coords: { lat: number, lng: number }): void {
    this.adjustedCoords = coords;
    this.locationConfirmed = true;

    this.bookService.reverseGeocode(coords.lat, coords.lng).subscribe({
      next: (result) => {
        if (this.suggestedLocation && result.address) {
          this.suggestedLocation = {
            ...this.suggestedLocation,
            lat: coords.lat,
            lng: coords.lng,
            placeName: result.address.city
              || result.address.town
              || result.address.village
              || result.address.county
              || this.suggestedLocation.placeName,
            country: result.address.country || this.suggestedLocation.country
          };
        }
      }
    });
  }

  onSubmit(): void {
    if (this.form.valid) {
      const locationToSave = this.suggestedLocation ? {
        ...this.suggestedLocation,
        lat: this.adjustedCoords?.lat ?? this.suggestedLocation.lat,
        lng: this.adjustedCoords?.lng ?? this.suggestedLocation.lng
      } : undefined;

      console.log('locationConfirmed:', this.locationConfirmed);
      console.log('suggestedLocation:', this.suggestedLocation);
      console.log('adjustedCoords:', this.adjustedCoords);
      console.log('locationToSave:', locationToSave);

      this.bookSubmitted.emit({
        book: this.form.value,
        location: this.locationConfirmed ? locationToSave : undefined
      });
    } else {
      this.form.markAllAsTouched();
    }
  }

  onCancel(): void {
    this.form.reset();
    this.suggestedLocation = undefined;
    this.locationConfirmed = false;
    this.adjustedCoords = undefined;
    this.cancelled.emit();
  }

  onAuthorBlur(): void {
    const title = this.form.get('title')?.value;
    const author = this.form.get('author')?.value;

    if (!title || !author) return;

    this.bookService.checkDuplicate(title, author).subscribe({
      next: (result) => {
        if (result.isDuplicate && !result.isFuzzy) {
          this.duplicateWarning = `"${result.existingTitle}" already exists in your library.`;
          this.duplicateBookId = result.existingBookId;
        } else if (result.isDuplicate && result.isFuzzy) {
          this.duplicateWarning = `Similar book found: "${result.existingTitle}" (${result.similarity}% match). Could this be the same book?`;
          this.duplicateBookId = result.existingBookId;
        } else {
          this.duplicateWarning = '';
          this.duplicateBookId = undefined;
        }
      }
    });
  }
}