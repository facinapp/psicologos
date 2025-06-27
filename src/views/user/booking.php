<!-- Book Appointment -->
<div class="container my-5">
    <div class="row">
        <div class="col-12">
            <h2><i class="bi bi-calendar-plus me-2"></i>Book an Appointment</h2>
            <p class="text-muted">Choose from available time slots to schedule your appointment.</p>
        </div>
    </div>

    <?php if (isset($_GET['success'])): ?>
        <div class="alert alert-success alert-dismissible fade show">
            <i class="bi bi-check-circle me-2"></i>Appointment booked successfully! You will receive confirmation once approved.
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        </div>
    <?php endif; ?>

    <?php if (isset($_GET['error'])): ?>
        <div class="alert alert-danger alert-dismissible fade show">
            <i class="bi bi-exclamation-triangle me-2"></i>
            <?php
            $errorMessages = [
                'invalid_slot' => 'Invalid time slot selected.',
                'slot_unavailable' => 'This time slot is no longer available.',
                'booking_failed' => 'Failed to book appointment. Please try again.'
            ];
            echo $errorMessages[$_GET['error']] ?? 'An error occurred.';
            ?>
            <button type="button" class="btn-close" data-bs-dismiss="alert"></button>
        </div>
    <?php endif; ?>

    <!-- Available Time Slots -->
    <div class="row">
        <div class="col-12">
            <div class="card">
                <div class="card-header">
                    <h5 class="mb-0"><i class="bi bi-calendar3 me-2"></i>Available Time Slots</h5>
                </div>
                <div class="card-body">
                    <?php if (empty($timeSlots)): ?>
                        <div class="text-center py-5">
                            <i class="bi bi-calendar-x text-muted" style="font-size: 3rem;"></i>
                            <h5 class="text-muted mt-3">No available time slots</h5>
                            <p class="text-muted">Please check back later or contact administration.</p>
                        </div>
                    <?php else: ?>
                        <form action="/book" method="POST">
                            <div class="row">
                                <?php 
                                $currentDate = '';
                                foreach ($timeSlots as $slot): 
                                    if (!$slot['is_booked']):
                                ?>
                                    <?php if ($currentDate !== $slot['date']): ?>
                                        <?php if ($currentDate !== ''): ?>
                                            </div> <!-- Close previous date row -->
                                        <?php endif; ?>
                                        <?php $currentDate = $slot['date']; ?>
                                        <div class="col-12 mb-3">
                                            <h6 class="text-primary">
                                                <i class="bi bi-calendar-day me-2"></i>
                                                <?= date('l, F j, Y', strtotime($slot['date'])) ?>
                                            </h6>
                                        </div>
                                        <div class="row mb-4">
                                    <?php endif; ?>
                                    
                                    <div class="col-md-6 col-lg-4 mb-3">
                                        <div class="card time-slot-card">
                                            <div class="card-body text-center">
                                                <h6 class="card-title">
                                                    <?= date('g:i A', strtotime($slot['start_time'])) ?> - 
                                                    <?= date('g:i A', strtotime($slot['end_time'])) ?>
                                                </h6>
                                                <?php if (!empty($slot['description'])): ?>
                                                    <p class="card-text text-muted small"><?= htmlspecialchars($slot['description']) ?></p>
                                                <?php endif; ?>
                                                <div class="form-check">
                                                    <input class="form-check-input" type="radio" name="time_slot_id" 
                                                           value="<?= $slot['id'] ?>" id="slot_<?= $slot['id'] ?>">
                                                    <label class="form-check-label" for="slot_<?= $slot['id'] ?>">
                                                        Select this slot
                                                    </label>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                <?php 
                                    endif;
                                endforeach; 
                                if ($currentDate !== ''): 
                                ?>
                                </div> <!-- Close last date row -->
                                <?php endif; ?>
                            </div>
                            
                            <div class="row mt-4">
                                <div class="col-12 text-center">
                                    <button type="submit" class="btn btn-primary btn-lg">
                                        <i class="bi bi-check-circle me-2"></i>Book Selected Appointment
                                    </button>
                                    <a href="/dashboard" class="btn btn-secondary btn-lg ms-3">
                                        <i class="bi bi-arrow-left me-2"></i>Back to Dashboard
                                    </a>
                                </div>
                            </div>
                        </form>
                    <?php endif; ?>
                </div>
            </div>
        </div>
    </div>

    <!-- Booking Information -->
    <div class="row mt-4">
        <div class="col-12">
            <div class="alert alert-info">
                <h6><i class="bi bi-info-circle me-2"></i>Booking Information</h6>
                <ul class="mb-0">
                    <li>Your appointment request will be reviewed and you'll receive confirmation</li>
                    <li>Please be available at the selected time</li>
                    <li>You can cancel appointments up to 24 hours in advance</li>
                    <li>For urgent matters, please contact our office directly</li>
                </ul>
            </div>
        </div>
    </div>
</div>

<style>
.time-slot-card {
    transition: all 0.2s ease-in-out;
    cursor: pointer;
}

.time-slot-card:hover {
    box-shadow: 0 4px 8px rgba(0,0,0,0.1);
    transform: translateY(-2px);
}

.time-slot-card .form-check-input:checked + .form-check-label {
    color: #0d6efd;
    font-weight: bold;
}

.time-slot-card:has(.form-check-input:checked) {
    border-color: #0d6efd;
    box-shadow: 0 0 0 0.2rem rgba(13, 110, 253, 0.25);
}
</style>

<script>
// Make entire card clickable
document.addEventListener('DOMContentLoaded', function() {
    const timeSlotCards = document.querySelectorAll('.time-slot-card');
    
    timeSlotCards.forEach(card => {
        card.addEventListener('click', function() {
            const radio = this.querySelector('.form-check-input');
            if (radio) {
                radio.checked = true;
            }
        });
    });
});
</script>
