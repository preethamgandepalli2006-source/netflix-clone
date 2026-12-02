document.addEventListener('DOMContentLoaded', () => {
    // FAQ Accordion functionality
    const faqItems = document.querySelectorAll('.faq-item');

    faqItems.forEach(item => {
        const questionBtn = item.querySelector('.faq-question');
        const answerDiv = item.querySelector('.faq-answer');

        questionBtn.addEventListener('click', () => {
            const isOpen = answerDiv.classList.contains('open');

            // Close all currently open answers
            document.querySelectorAll('.faq-answer').forEach(ans => {
                ans.style.maxHeight = null;
                ans.classList.remove('open');
            });
            document.querySelectorAll('.faq-question').forEach(btn => {
                btn.classList.remove('active');
            });

            // If the clicked one was not open, open it
            if (!isOpen) {
                answerDiv.classList.add('open');
                questionBtn.classList.add('active');
                answerDiv.style.maxHeight = answerDiv.scrollHeight + 48 + "px"; // 48 is for top/bottom padding
            }
        });
    });

    // Sticky Navigation on Scroll
    const navbar = document.querySelector('.navbar');
    window.addEventListener('scroll', () => {
        if (window.scrollY > 10) {
            navbar.classList.add('sticky');
        } else {
            navbar.classList.remove('sticky');
        }
    });

    // Form Validation Functionality
    const forms = document.querySelectorAll('.email-form');

    forms.forEach(form => {
        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const emailInput = form.querySelector('input[type="email"]');
            const inputGroup = form.querySelector('.input-group');
            
            // Basic email validation regex
            const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

            // Remove existing error message if any
            const existingError = inputGroup.querySelector('.error-message');
            if (existingError) {
                existingError.remove();
            }

            if (!emailInput.value || !emailRegex.test(emailInput.value)) {
                inputGroup.classList.add('error');
                const errorMsg = document.createElement('div');
                errorMsg.classList.add('error-message');
                errorMsg.innerHTML = `
                    <svg width="16" height="16" viewBox="0 0 16 16" fill="var(--primary-red)" xmlns="http://www.w3.org/2000/svg" style="vertical-align: middle; margin-right: 4px;">
                        <path fill-rule="evenodd" clip-rule="evenodd" d="M8 15.5C12.1421 15.5 15.5 12.1421 15.5 8C15.5 3.85786 12.1421 0.5 8 0.5C3.85786 0.5 0.5 3.85786 0.5 8C0.5 12.1421 3.85786 15.5 8 15.5ZM7.25 4V9H8.75V4H7.25ZM7.25 10.5V12H8.75V10.5H7.25Z"/>
                    </svg>
                    Email is required.
                `;
                errorMsg.style.display = 'block';
                inputGroup.appendChild(errorMsg);
            } else {
                inputGroup.classList.remove('error');
                // Simulate form submission success
                alert(`Success! Ready to get started with ${emailInput.value}`);
                emailInput.value = '';
            }
        });
    });
});
