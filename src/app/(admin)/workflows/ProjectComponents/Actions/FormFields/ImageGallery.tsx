'use client';

import { useState } from 'react';
import { X, ChevronLeft, ChevronRight, ZoomIn, Download } from 'lucide-react';
import { getSafeDisplayImageUrl } from '@/lib/shared/image-security';
import { Dialog, DialogTitle } from '@/components/ui/Dialog';

interface ImageData {
  url: string;
  filename?: string;
  field_id?: string;
  uploaded_at?: string;
}

interface ImageGalleryProps {
  images: ImageData[];
  title?: string;
  maxImagesPerPage?: number;
}

export function ImageGallery({ images, title = 'Uploaded Images', maxImagesPerPage = 3 }: ImageGalleryProps) {
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [currentPage, setCurrentPage] = useState(0);

  if (!images || images.length === 0) {
    return (
      <div className="text-sm text-gray-500 p-4 text-center bg-gray-50 rounded-lg border border-gray-200">
        No images uploaded
      </div>
    );
  }

  // Calculate pagination
  const totalPages = Math.ceil(images.length / maxImagesPerPage);
  const startIndex = currentPage * maxImagesPerPage;
  const endIndex = Math.min(startIndex + maxImagesPerPage, images.length);
  const currentImages = images.slice(startIndex, endIndex);
  const hasPrevPage = currentPage > 0;
  const hasNextPage = currentPage < totalPages - 1;

  const goToPrevPage = () => {
    if (hasPrevPage) {
      setCurrentPage(currentPage - 1);
    }
  };

  const goToNextPage = () => {
    if (hasNextPage) {
      setCurrentPage(currentPage + 1);
    }
  };

  const openLightbox = (index: number) => {
    // Calculate actual index in full images array
    const actualIndex = startIndex + index;
    setSelectedIndex(actualIndex);
    setIsLightboxOpen(true);
  };

  const closeLightbox = () => {
    setIsLightboxOpen(false);
    setSelectedIndex(null);
  };

  const navigateImage = (direction: 'prev' | 'next') => {
    if (selectedIndex === null) return;
    
    if (direction === 'prev') {
      setSelectedIndex(selectedIndex > 0 ? selectedIndex - 1 : images.length - 1);
    } else {
      setSelectedIndex(selectedIndex < images.length - 1 ? selectedIndex + 1 : 0);
    }
  };

  const handleDownload = (imageUrl: string, filename?: string) => {
    const link = document.createElement('a');
    link.href = getSafeDisplayImageUrl(imageUrl);
    link.download = filename || 'image.jpg';
    link.target = '_blank';
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  return (
    <div className="space-y-4">
      <h4 className="text-sm font-semibold text-gray-700 mb-3">
        {title} ({images.length})
        {totalPages > 1 && (
          <span className="text-xs text-gray-500 ml-2">
            (Page {currentPage + 1} of {totalPages})
          </span>
        )}
      </h4>
      
      {/* Image Container with Pagination */}
      <div className="relative">
        {/* Previous Arrow */}
        {hasPrevPage && (
          <button
            onClick={goToPrevPage}
            className="absolute left-0 top-1/2 -translate-y-1/2 -translate-x-4 z-10 bg-card rounded-full shadow-lg p-2 hover:bg-gray-50 transition-all border border-gray-200"
            aria-label="Previous page"
          >
            <ChevronLeft className="w-5 h-5 text-gray-700" />
          </button>
        )}

        {/* Image Grid - Fixed height, width based on number of images */}
        <div 
          className="flex gap-4 justify-center items-center"
          style={{ 
            minHeight: '300px',
            height: '300px'
          }}
        >
          {currentImages.map((image, index) => (
            <div
              key={startIndex + index}
              className="relative group cursor-pointer border border-gray-200 rounded-lg overflow-hidden hover:border-blue-500 transition-all bg-gray-50 flex-shrink-0"
              onClick={() => openLightbox(index)}
              style={{
                width: `${100 / currentImages.length}%`,
                maxWidth: '300px',
                height: '300px'
              }}
            >
              {/* Image */}
              <div className="w-full h-full relative">
                <img
                  src={getSafeDisplayImageUrl(image.url)}
                  alt={image.filename || `Image ${startIndex + index + 1}`}
                  className="h-full w-full object-contain"
                  loading="lazy"
                  onError={(event) => {
                    console.error('Failed to load image:', {
                      url: image.url,
                      filename: image.filename,
                      error: 'Image failed to load'
                    });
                    event.currentTarget.src =
                      'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="100" height="100"%3E%3Crect width="100" height="100" fill="%23f3f4f6"/%3E%3Ctext x="50" y="50" text-anchor="middle" dominant-baseline="middle" fill="%236b7280" font-size="12"%3EImage not found%3C/text%3E%3C/svg%3E';
                  }}
                />
                
                {/* Overlay on hover */}
                <div className="absolute inset-0 bg-black bg-opacity-0 group-hover:bg-opacity-50 transition-all flex items-center justify-center">
                  <ZoomIn className="w-8 h-8 text-white opacity-0 group-hover:opacity-100 transition-opacity" />
                </div>
              </div>

              {/* Image Info */}
              <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black/80 via-black/60 to-transparent p-2">
                {image.filename && (
                  <p className="text-xs text-white truncate" title={image.filename}>
                    {image.filename}
                  </p>
                )}
                {image.field_id && (
                  <p className="text-xs text-white/80 mt-0.5">
                    Field: {image.field_id}
                  </p>
                )}
              </div>
            </div>
          ))}
        </div>

        {/* Next Arrow */}
        {hasNextPage && (
          <button
            onClick={goToNextPage}
            className="absolute right-0 top-1/2 -translate-y-1/2 translate-x-4 z-10 bg-card rounded-full shadow-lg p-2 hover:bg-gray-50 transition-all border border-gray-200"
            aria-label="Next page"
          >
            <ChevronRight className="w-5 h-5 text-gray-700" />
          </button>
        )}
      </div>

      {/* Pagination Dots */}
      {totalPages > 1 && (
        <div className="flex justify-center gap-2 mt-4">
          {Array.from({ length: totalPages }).map((_, pageIndex) => (
            <button
              key={pageIndex}
              onClick={() => setCurrentPage(pageIndex)}
              className={`w-2 h-2 rounded-full transition-all ${
                pageIndex === currentPage
                  ? 'bg-blue-600 w-6'
                  : 'bg-gray-300 hover:bg-gray-400'
              }`}
              aria-label={`Go to page ${pageIndex + 1}`}
            />
          ))}
        </div>
      )}

      {/* Lightbox Modal */}
      {isLightboxOpen && selectedIndex !== null && (
        <Dialog open onOpenChange={open => { if (!open) closeLightbox(); }} hasDescription={false} className="fixed inset-0 max-w-none">
          <DialogTitle className="sr-only">{images[selectedIndex].filename || 'Image gallery'}</DialogTitle>
          <div
            className="flex h-full items-center justify-center bg-black/95 p-4"
            onClick={event => { if (event.target === event.currentTarget) closeLightbox(); }}
            onKeyDown={event => {
              if (event.key === 'ArrowLeft') navigateImage('prev');
              if (event.key === 'ArrowRight') navigateImage('next');
            }}
          >
          {/* Close Button */}
          <button
            onClick={closeLightbox}
            className="absolute right-4 top-4 z-10 inline-flex size-10 items-center justify-center rounded-md bg-neutral-900 text-white transition-colors hover:bg-neutral-800 focus-visible:outline-white"
            aria-label="Close"
          >
            <X aria-hidden="true" className="size-5" />
          </button>

          {/* Navigation Buttons */}
          {images.length > 1 && (
            <>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  navigateImage('prev');
                }}
                className="absolute left-4 top-1/2 -translate-y-1/2 text-white hover:text-gray-300 transition-colors z-10 bg-black bg-opacity-50 rounded-full p-2"
                aria-label="Previous image"
              >
                <ChevronLeft className="w-6 h-6" />
              </button>
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  navigateImage('next');
                }}
                className="absolute right-4 top-1/2 -translate-y-1/2 text-white hover:text-gray-300 transition-colors z-10 bg-black bg-opacity-50 rounded-full p-2"
                aria-label="Next image"
              >
                <ChevronRight className="w-6 h-6" />
              </button>
            </>
          )}

          {/* Image Container */}
          <div
            className="max-w-7xl max-h-[90vh] relative"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={getSafeDisplayImageUrl(images[selectedIndex].url)}
              alt={images[selectedIndex].filename || `Image ${selectedIndex + 1}`}
              className="max-w-full max-h-[90vh] object-contain rounded-lg"
              onError={(event) => {
                console.error('Failed to load lightbox image:', {
                  url: images[selectedIndex].url,
                  filename: images[selectedIndex].filename
                });
                event.currentTarget.src =
                  'data:image/svg+xml,%3Csvg xmlns="http://www.w3.org/2000/svg" width="400" height="400"%3E%3Crect width="400" height="400" fill="%23f3f4f6"/%3E%3Ctext x="200" y="200" text-anchor="middle" dominant-baseline="middle" fill="%236b7280" font-size="16"%3EImage not found%3C/text%3E%3C/svg%3E';
              }}
            />

            {/* Image Info Overlay */}
            <div className="absolute bottom-0 left-0 right-0 bg-gradient-to-t from-black via-black/80 to-transparent p-4 text-white">
              <div className="flex items-center justify-between">
                <div>
                  {images[selectedIndex].filename && (
                    <p className="text-sm font-medium">{images[selectedIndex].filename}</p>
                  )}
                  {images[selectedIndex].field_id && (
                    <p className="text-xs text-gray-300 mt-1">
                      Field: {images[selectedIndex].field_id}
                    </p>
                  )}
                  {images.length > 1 && (
                    <p className="text-xs text-gray-300 mt-1">
                      {selectedIndex + 1} of {images.length}
                    </p>
                  )}
                </div>
                <button
                  onClick={() => handleDownload(
                    images[selectedIndex].url,
                    images[selectedIndex].filename
                  )}
                  className="flex items-center gap-2 px-3 py-2 bg-white/20 hover:bg-white/30 rounded-lg transition-colors"
                  aria-label="Download image"
                >
                  <Download className="w-4 h-4" />
                  <span className="text-sm">Download</span>
                </button>
              </div>
            </div>
          </div>

          </div>
        </Dialog>
      )}
    </div>
  );
}
