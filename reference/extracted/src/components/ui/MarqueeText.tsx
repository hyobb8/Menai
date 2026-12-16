import React, { useState, useEffect, useRef } from 'react';

export const MarqueeText = ({ text, className, textClassName }: { text: string, className?: string, textClassName?: string }) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [isOverflowing, setIsOverflowing] = useState(false);

  useEffect(() => {
    const checkOverflow = () => {
      if (containerRef.current && textRef.current) {
        setIsOverflowing(textRef.current.offsetWidth > containerRef.current.offsetWidth);
      }
    };
    
    const timer = setTimeout(checkOverflow, 50);
    window.addEventListener('resize', checkOverflow);
    
    return () => {
      clearTimeout(timer);
      window.removeEventListener('resize', checkOverflow);
    };
  }, [text]);

  return (
    <div 
      ref={containerRef} 
      className={`w-full overflow-hidden whitespace-nowrap relative ${className || ''}`}
      style={{
        maskImage: isOverflowing ? 'linear-gradient(to right, transparent, black 5%, black 95%, transparent)' : 'none',
        WebkitMaskImage: isOverflowing ? 'linear-gradient(to right, transparent, black 5%, black 95%, transparent)' : 'none',
        textAlign: isOverflowing ? 'left' : 'center'
      }}
    >
      <div className={`inline-block ${isOverflowing ? 'animate-marquee' : ''}`}>
        <span ref={textRef} className={`${textClassName || ''} ${isOverflowing ? 'pr-12' : ''}`}>{text}</span>
        {isOverflowing && <span className={`${textClassName || ''} pr-12`}>{text}</span>}
      </div>
    </div>
  );
};
